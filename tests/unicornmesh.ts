import * as anchor from "@anchor-lang/core";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import {
  createMint,
  getAccount,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { expect } from "chai";
import { createHash } from "crypto";

import {
  UnicornMeshClient,
  splitAmount,
  toBaseUnits,
  type MilestoneInput,
  type RecipientInput,
} from "../sdk/src";

const CONFIRMED = { commitment: "confirmed" as const };
const USDC = (n: number | string) => toBaseUnits(n);

async function expectError(p: Promise<unknown>, code: string) {
  try {
    await p;
  } catch (e: any) {
    const text = [String(e), e?.message, ...(e?.logs ?? []), ...(e?.transactionLogs ?? [])].join("\n");
    expect(text, `expected error ${code}`).to.include(code);
    return;
  }
  expect.fail(`expected ${code}, but the transaction succeeded`);
}

describe("unicornmesh", () => {
  const provider = AnchorProvider.env();
  anchor.setProvider(provider);
  const connection = provider.connection;
  const payer = (provider.wallet as Wallet).payer;

  const funder = new UnicornMeshClient(provider);
  const projectKp = Keypair.generate();
  const depA = Keypair.generate();
  const depB = Keypair.generate();
  const outsiderKp = Keypair.generate();
  const clientFor = (kp: Keypair) =>
    new UnicornMeshClient(new AnchorProvider(connection, new Wallet(kp), { commitment: "confirmed" }));
  const project = clientFor(projectKp);
  const outsider = clientFor(outsiderKp);

  let mint: PublicKey;
  let otherMint: PublicKey;

  const recipients = (): RecipientInput[] => [
    { wallet: projectKp.publicKey, bps: 6000, role: "project", label: "Project team", repoUrl: "https://github.com/acme/indexer" },
    { wallet: depA.publicKey, bps: 2500, role: "dependency", label: "Dependency A", repoUrl: "https://github.com/acme/borsh-lite" },
    { wallet: depB.publicKey, bps: 1500, role: "dependency", label: "Dependency B", repoUrl: "https://github.com/acme/rpc-pool" },
  ];
  const milestones = (): MilestoneInput[] => [
    { title: "Indexer v1", description: "Ship the account indexer", amount: USDC(400), recipients: recipients() },
    { title: "Docs and SDK", description: "Public docs and TS SDK", amount: USDC(600), recipients: recipients() },
  ];
  const balance = async (owner: PublicKey) => {
    try {
      return (await getAccount(connection, getAssociatedTokenAddressSync(mint, owner, true))).amount;
    } catch {
      return 0n;
    }
  };
  const draftGrant = (overrides: Partial<Parameters<UnicornMeshClient["createFundedGrant"]>[0]> = {}) =>
    funder.createFundedGrant({
      name: "Solana indexer grant",
      description: "Milestone grant for an open-source indexer",
      repoUrl: "https://github.com/acme/indexer",
      project: projectKp.publicKey,
      mint,
      milestones: milestones(),
      deposit: USDC(1000),
      fund: false,
      ...overrides,
    });

  before(async () => {
    for (const kp of [projectKp, depA, depB, outsiderKp]) {
      const sig = await connection.requestAirdrop(kp.publicKey, 2 * LAMPORTS_PER_SOL);
      await connection.confirmTransaction(sig, "confirmed");
    }
    mint = await createMint(connection, payer, payer.publicKey, null, 6, undefined, CONFIRMED);
    otherMint = await createMint(connection, payer, payer.publicKey, null, 6, undefined, CONFIRMED);
    for (const m of [mint, otherMint]) {
      const ata = await getOrCreateAssociatedTokenAccount(connection, payer, m, payer.publicKey, false, "confirmed", CONFIRMED);
      await mintTo(connection, payer, m, ata.address, payer, USDC(10_000), [], CONFIRMED);
    }
  });

  describe("project profiles", () => {
    it("registers maintainers as discoverable recipients", async () => {
      await project.send([
        await project.registerProjectIx({
          name: "acme/indexer",
          repoUrl: "https://github.com/acme/indexer",
          license: "Apache-2.0",
          description: "Open-source Solana account indexer",
          fundingGoal: USDC(5000),
        }),
      ]);
      const p = await funder.fetchProject(projectKp.publicKey);
      expect(p?.name).to.eq("acme/indexer");
      expect(p?.license).to.eq("Apache-2.0");
    });
  });

  describe("happy path: the 1,000 USDC demo grant", () => {
    let grant: PublicKey;

    it("creates a grant with two milestones and committed distributions", async () => {
      ({ grant } = await draftGrant());
      const g = (await funder.fetchGrant(grant))!;
      expect(g.status).to.eq("draft");
      expect(g.milestoneCount).to.eq(2);
      expect(g.configuredCount).to.eq(2);
      expect(g.totalAllocated).to.eq(USDC(1000));
      expect(g.configNonce).to.eq(4);
      const dists = await funder.fetchDistributions(grant);
      expect(dists).to.have.length(2);
      expect(dists[0].recipients.map((r) => r.bps)).to.deep.eq([6000, 2500, 1500]);
    });

    it("rejects a deposit made against a stale configuration nonce", async () => {
      await expectError(funder.send([await funder.depositIx(grant, mint, USDC(1000), 3)]), "ConfigChanged");
    });

    it("rejects a deposit that does not cover the milestone allocations", async () => {
      await expectError(funder.send([await funder.depositIx(grant, mint, USDC(999), 4)]), "InsufficientFunds");
    });

    it("rejects a deposit from a token account with the wrong mint", async () => {
      const ix = await funder.program.methods
        .depositFunds(new anchor.BN(USDC(1000).toString()), 4)
        .accountsPartial({
          authority: funder.wallet,
          grant,
          mint,
          funderToken: getAssociatedTokenAddressSync(otherMint, funder.wallet),
          vault: funder.vaultPda(grant),
        })
        .instruction();
      await expectError(funder.send([ix]), "InvalidMint");
    });

    it("accepts a USDC deposit and activates the grant", async () => {
      await funder.send([await funder.depositIx(grant, mint, USDC(1000), 4)]);
      const g = (await funder.fetchGrant(grant))!;
      expect(g.status).to.eq("active");
      expect(g.totalDeposited).to.eq(USDC(1000));
      expect((await getAccount(connection, funder.vaultPda(grant))).amount).to.eq(USDC(1000));
    });

    it("blocks recipient changes after funding", async () => {
      const m0 = funder.milestonePda(grant, 0);
      const hijack = recipients();
      hijack[1].wallet = outsiderKp.publicKey;
      await expectError(project.send([await project.registerDistributionIx(grant, m0, hijack)]), "DistributionLocked");
      await expectError(funder.send([await funder.registerDistributionIx(grant, m0, hijack)]), "DistributionLocked");
    });

    it("blocks approval before submission", async () => {
      await expectError(
        funder.send([await funder.reviewIx("approve", grant, funder.milestonePda(grant, 0))]),
        "InvalidMilestoneState",
      );
    });

    it("only the project can submit evidence", async () => {
      const m0 = funder.milestonePda(grant, 0);
      await expectError(
        outsider.send([await outsider.submitMilestoneIx(grant, m0, "https://x", "", new Uint8Array(32))]),
        "Unauthorized",
      );
      const evidence = JSON.stringify({ prs: ["https://github.com/acme/indexer/pull/42"] });
      const hash = createHash("sha256").update(evidence).digest();
      await project.send([
        await project.submitMilestoneIx(grant, m0, "https://github.com/acme/indexer/pull/42", "Indexer shipped", hash),
      ]);
      const [m] = await funder.fetchMilestones(grant);
      expect(m.status).to.eq("submitted");
      expect(Buffer.from(m.evidenceHash).equals(hash)).to.eq(true);
    });

    it("rejects approval by anyone other than the approval authority", async () => {
      const m0 = funder.milestonePda(grant, 0);
      await expectError(project.send([await project.reviewIx("approve", grant, m0)]), "Unauthorized");
      await expectError(outsider.send([await outsider.reviewIx("approve", grant, m0)]), "Unauthorized");
    });

    it("blocks release before approval", async () => {
      await expectError(funder.release(grant, funder.milestonePda(grant, 0)), "InvalidMilestoneState");
    });

    it("approves milestone 1 and distributes 240 / 100 / 60 USDC", async () => {
      const m0 = funder.milestonePda(grant, 0);
      const sigs = await funder.approveAndRelease(grant, m0, "Looks great");
      expect(sigs).to.have.length(1); // approval and payout are atomic
      expect(await balance(projectKp.publicKey)).to.eq(USDC(240));
      expect(await balance(depA.publicKey)).to.eq(USDC(100));
      expect(await balance(depB.publicKey)).to.eq(USDC(60));
      expect((await getAccount(connection, funder.vaultPda(grant))).amount).to.eq(USDC(600));

      const [rec] = await funder.fetchRecords(grant);
      expect(rec.total).to.eq(USDC(400));
      expect(rec.amounts).to.deep.eq([USDC(240), USDC(100), USDC(60)]);
      const g = (await funder.fetchGrant(grant))!;
      expect(g.totalReleased).to.eq(USDC(400));
      expect(g.paidCount).to.eq(1);
    });

    it("prevents paying the same milestone twice", async () => {
      const m0 = funder.milestonePda(grant, 0);
      await expectError(funder.release(grant, m0), "InvalidMilestoneState");
      await expectError(funder.send([await funder.reviewIx("approve", grant, m0)]), "InvalidMilestoneState");
      expect(await balance(projectKp.publicKey)).to.eq(USDC(240));
    });

    it("supports a request for more evidence and resubmission", async () => {
      const m1 = funder.milestonePda(grant, 1);
      await project.send([await project.submitMilestoneIx(grant, m1, "https://github.com/acme/indexer/releases/v0.1", "Docs draft", new Uint8Array(32))]);
      await funder.send([await funder.reviewIx("changes", grant, m1, "Please link the SDK release")]);
      let [, m] = await funder.fetchMilestones(grant);
      expect(m.status).to.eq("changesRequested");
      await project.send([await project.submitMilestoneIx(grant, m1, "https://github.com/acme/indexer/releases/v1.0", "SDK released", new Uint8Array(32))]);
      [, m] = await funder.fetchMilestones(grant);
      expect(m.status).to.eq("submitted");
      expect(m.submissionCount).to.eq(2);
    });

    it("a rejected milestone releases no money", async () => {
      const m1 = funder.milestonePda(grant, 1);
      await funder.send([await funder.reviewIx("reject", grant, m1, "Out of scope")]);
      await expectError(funder.release(grant, m1), "InvalidMilestoneState");
      expect(await balance(projectKp.publicKey)).to.eq(USDC(240));
      const g = (await funder.fetchGrant(grant))!;
      expect(g.status).to.eq("completed");
      expect(g.totalForfeited).to.eq(USDC(600));
    });

    it("returns the unspent 600 USDC to the funder", async () => {
      const before = await balance(funder.wallet);
      await funder.send([await funder.withdrawIx(grant, mint)]);
      expect((await balance(funder.wallet)) - before).to.eq(USDC(600));
      await expectError(funder.send([await funder.withdrawIx(grant, mint)]), "NothingToWithdraw");
    });
  });

  describe("validation", () => {
    it("rejects allocations that do not sum to 10,000 bps", async () => {
      const ms = milestones();
      ms[0].recipients[0].bps = 5000; // total 9,000
      await expectError(draftGrant({ milestones: ms }), "InvalidAllocationTotal");
    });

    it("rejects allocations above 10,000 bps", async () => {
      const ms = milestones();
      ms[0].recipients[0].bps = 7000; // total 11,000
      await expectError(draftGrant({ milestones: ms }), "InvalidAllocationTotal");
    });

    it("rejects zero allocations and duplicate wallets", async () => {
      const zero = milestones();
      zero[0].recipients[2].bps = 0;
      zero[0].recipients[0].bps = 7500;
      await expectError(draftGrant({ milestones: zero }), "ZeroAllocation");
      const dup = milestones();
      dup[0].recipients[2].wallet = depA.publicKey;
      await expectError(draftGrant({ milestones: dup }), "DuplicateRecipient");
    });

    it("requires the funded project as a Project-role recipient", async () => {
      const ms = milestones();
      ms[0].recipients[0].role = "contributor";
      await expectError(draftGrant({ milestones: ms }), "ProjectRecipientMissing");
    });

    it("rejects a non-6-decimal mint", async () => {
      const nine = await createMint(connection, payer, payer.publicKey, null, 9, undefined, CONFIRMED);
      await expectError(draftGrant({ mint: nine }), "InvalidMint");
    });

    it("rejects distribution changes from unrelated wallets", async () => {
      const { grant } = await draftGrant();
      await expectError(
        outsider.send([await outsider.registerDistributionIx(grant, funder.milestonePda(grant, 0), recipients())]),
        "Unauthorized",
      );
    });

    it("lets the project propose a new split in Draft, which changes the nonce", async () => {
      const { grant } = await draftGrant();
      const r = recipients();
      r[0].bps = 7000;
      r[1].bps = 1500;
      await project.send([await project.registerDistributionIx(grant, funder.milestonePda(grant, 0), r)]);
      const g = (await funder.fetchGrant(grant))!;
      expect(g.configNonce).to.eq(5);
      // The funder's earlier review (nonce 4) is now stale.
      await expectError(funder.send([await funder.depositIx(grant, mint, USDC(1000), 4)]), "ConfigChanged");
    });

    it("rejects a release whose recipient accounts do not match the committed split", async () => {
      const { grant } = await draftGrant({ fund: true });
      const m0 = funder.milestonePda(grant, 0);
      await project.send([await project.submitMilestoneIx(grant, m0, "https://github.com/acme/indexer/pull/1", "", new Uint8Array(32))]);
      await funder.send([await funder.reviewIx("approve", grant, m0)]);
      const { pre, release } = await funder.releaseIxs(grant, m0);
      // Swap Dependency A's token account for the outsider's.
      const outsiderAta = (await getOrCreateAssociatedTokenAccount(connection, payer, mint, outsiderKp.publicKey, false, "confirmed", CONFIRMED)).address;
      release.keys[release.keys.length - 2].pubkey = outsiderAta;
      await expectError(funder.send([...pre, release]), "RecipientMismatch");
    });
  });

  describe("cancellation and surplus", () => {
    it("only lets the funder withdraw surplus while active", async () => {
      const { grant } = await draftGrant({ fund: true, deposit: USDC(1100) });
      const before = await balance(funder.wallet);
      await funder.send([await funder.withdrawIx(grant, mint)]);
      expect((await balance(funder.wallet)) - before).to.eq(USDC(100));
      await expectError(funder.send([await funder.withdrawIx(grant, mint)]), "NothingToWithdraw");
    });

    it("blocks cancellation while an approved milestone is unpaid, then refunds the rest", async () => {
      const { grant } = await draftGrant({ fund: true });
      const m0 = funder.milestonePda(grant, 0);
      await expectError(outsider.send([await outsider.cancelIx(grant)]), "Unauthorized");
      await project.send([await project.submitMilestoneIx(grant, m0, "https://github.com/acme/indexer/pull/7", "", new Uint8Array(32))]);
      await funder.send([await funder.reviewIx("approve", grant, m0)]);
      await expectError(funder.send([await funder.cancelIx(grant)]), "ApprovedMilestonePending");

      // Release is permissionless: the project cranks its own payout.
      const projBefore = await balance(projectKp.publicKey);
      await project.release(grant, m0);
      expect((await balance(projectKp.publicKey)) - projBefore).to.eq(USDC(240));

      await funder.send([await funder.cancelIx(grant)]);
      expect((await funder.fetchGrant(grant))!.status).to.eq("cancelled");
      await expectError(funder.send([await funder.depositIx(grant, mint, USDC(1), 4)]), "GrantClosed");

      const before = await balance(funder.wallet);
      await expectError(outsider.send([await outsider.withdrawIx(grant, mint)]), "Unauthorized");
      await funder.send([await funder.withdrawIx(grant, mint)]);
      expect((await balance(funder.wallet)) - before).to.eq(USDC(600));
      expect((await getAccount(connection, funder.vaultPda(grant))).amount).to.eq(0n);
    });

    it("cancelled grants cannot accept submissions", async () => {
      const { grant } = await draftGrant({ fund: true });
      await funder.send([await funder.cancelIx(grant)]);
      await expectError(
        project.send([await project.submitMilestoneIx(grant, funder.milestonePda(grant, 0), "https://x", "", new Uint8Array(32))]),
        "GrantNotActive",
      );
    });
  });

  describe("review deadlines protect the project", () => {
    const submit = async (grant: PublicKey, index: number) =>
      project.send([
        await project.submitMilestoneIx(grant, funder.milestonePda(grant, index), "https://github.com/acme/indexer/pull/9", "", new Uint8Array(32)),
      ]);
    /** Waits until the cluster clock passes `unix`. */
    const waitUntil = async (unix: number) => {
      for (let i = 0; i < 60; i++) {
        const t = await connection.getBlockTime(await connection.getSlot("confirmed"));
        if (t !== null && t > unix) return;
        await new Promise((r) => setTimeout(r, 500));
      }
      throw new Error("cluster clock did not advance");
    };

    it("rejects a review window of zero or above 90 days", async () => {
      await expectError(draftGrant({ reviewWindowSecs: 0 }), "InvalidReviewWindow");
      await expectError(draftGrant({ reviewWindowSecs: 91 * 86_400 }), "InvalidReviewWindow");
    });

    it("defaults the review window to 7 days", async () => {
      const { grant } = await draftGrant();
      expect((await funder.fetchGrant(grant))!.reviewWindowSecs).to.eq(7 * 86_400);
    });

    it("blocks cancellation while submitted work awaits review", async () => {
      const { grant } = await draftGrant({ fund: true });
      await submit(grant, 0);
      expect((await funder.fetchGrant(grant))!.submittedCount).to.eq(1);
      await expectError(funder.send([await funder.cancelIx(grant)]), "MilestoneUnderReview");
    });

    it("blocks request-changes-then-cancel until the resubmission window passes", async () => {
      const { grant } = await draftGrant({ fund: true });
      await submit(grant, 0);
      await funder.send([await funder.reviewIx("changes", grant, funder.milestonePda(grant, 0), "Add tests")]);
      const g = (await funder.fetchGrant(grant))!;
      expect(g.submittedCount).to.eq(0);
      await expectError(funder.send([await funder.cancelIx(grant)]), "MilestoneUnderReview");
    });

    it("allows cancellation once the project lets the resubmission window lapse", async () => {
      const { grant } = await draftGrant({ fund: true, reviewWindowSecs: 2 });
      await submit(grant, 0);
      await funder.send([await funder.reviewIx("changes", grant, funder.milestonePda(grant, 0), "Add tests")]);
      await waitUntil((await funder.fetchGrant(grant))!.resubmitDeadline);
      await funder.send([await funder.cancelIx(grant)]);
      expect((await funder.fetchGrant(grant))!.status).to.eq("cancelled");
    });

    it("lets anyone auto-approve and pay out once the approver misses the window", async () => {
      const { grant } = await draftGrant({ fund: true, reviewWindowSecs: 2 });
      const m0 = funder.milestonePda(grant, 0);
      await submit(grant, 0);
      await expectError(outsider.autoApproveAndRelease(grant, m0), "ReviewWindowOpen");

      const [m] = await funder.fetchMilestones(grant);
      await waitUntil(m.submittedAt + 2);
      const before = await balance(depA.publicKey);
      await outsider.autoApproveAndRelease(grant, m0);

      const [paid] = await funder.fetchMilestones(grant);
      expect(paid.status).to.eq("paid");
      expect(paid.approver.equals(PublicKey.default)).to.eq(true);
      expect((await balance(depA.publicKey)) - before).to.eq(USDC(100));
      expect((await funder.fetchGrant(grant))!.submittedCount).to.eq(0);
    });

    it("auto-approve cannot touch a milestone that is not submitted", async () => {
      const { grant } = await draftGrant({ fund: true, reviewWindowSecs: 1 });
      await expectError(
        outsider.send([await outsider.autoApproveIx(grant, funder.milestonePda(grant, 0))]),
        "InvalidMilestoneState",
      );
    });
  });

  describe("split maths (SDK mirror of on-chain logic)", () => {
    it("assigns rounding dust to the project", () => {
      const shares = splitAmount(1n, [
        { bps: 3333, role: "dependency" },
        { bps: 3334, role: "project" },
        { bps: 3333, role: "dependency" },
      ]);
      expect(shares).to.deep.eq([0n, 1n, 0n]);
      expect(splitAmount(USDC(400), recipients()).map(String)).to.deep.eq(["240000000", "100000000", "60000000"]);
    });
  });
});
