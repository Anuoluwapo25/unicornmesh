import * as anchor from "@anchor-lang/core";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import {
  createMint,
  getAccount,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import { Keypair, LAMPORTS_PER_SOL, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { expect } from "chai";
import { createHash } from "crypto";

import { UnicornMeshClient, quoteBond, toBaseUnits, type BondPolicyInput } from "../sdk/src";

const CONFIRMED = { commitment: "confirmed" as const };
const USDC = (n: number | string) => toBaseUnits(n);
const SHA = "a".repeat(40);
const report = (s: string) => new Uint8Array(createHash("sha256").update(s).digest());

let connectionForLogs: anchor.web3.Connection;

async function expectError(p: Promise<unknown>, code: string) {
  try {
    await p;
  } catch (e: any) {
    const fetched = typeof e?.getLogs === "function" ? await e.getLogs(connectionForLogs).catch(() => []) : [];
    const text = [String(e), e?.message, ...(e?.logs ?? []), ...(e?.transactionLogs ?? []), ...(fetched ?? [])].join("\n");
    expect(text, `expected error ${code}`).to.include(code);
    return;
  }
  expect.fail(`expected ${code}, but the transaction succeeded`);
}

describe("patchbond", () => {
  const provider = AnchorProvider.env();
  anchor.setProvider(provider);
  const connection = provider.connection;
  const payer = (provider.wallet as Wallet).payer;
  connectionForLogs = connection;

  const maintainerKp = Keypair.generate();
  const checkerKp = Keypair.generate();
  const treasuryKp = Keypair.generate();
  const aliceKp = Keypair.generate(); // real contributor
  const bobKp = Keypair.generate(); // real contributor, gets a wrong verdict
  const spammerKp = Keypair.generate();
  const outsiderKp = Keypair.generate();
  const clientFor = (kp: Keypair) =>
    new UnicornMeshClient(new AnchorProvider(connection, new Wallet(kp), { commitment: "confirmed" }));
  const maintainer = clientFor(maintainerKp);
  const checker = clientFor(checkerKp);
  const bob = clientFor(bobKp);
  const outsider = clientFor(outsiderKp);
  const fakeChecker = clientFor(outsiderKp);

  let mint: PublicKey;
  let policy: PublicKey;

  const policyInput = (over: Partial<BondPolicyInput> = {}): BondPolicyInput => ({
    checker: checkerKp.publicKey,
    forfeitRecipient: treasuryKp.publicKey,
    pricing: {
      baseAmount: USDC("0.5"),
      maxAmount: USDC(20),
      repoSurgeBps: 2_500, // +25% per open bond on the repo
      personalSurgeBps: 5_000, // +50% per bond the contributor has open
      forfeitPenaltyBps: 10_000, // +100% per past forfeit
      reputationDiscountBps: 1_000, // −10% per past refund
      maxDiscountBps: 5_000, // at most −50%
    },
    ...over,
  });
  const balance = async (owner: PublicKey) => {
    try {
      return (await getAccount(connection, getAssociatedTokenAddressSync(mint, owner, true))).amount;
    } catch {
      return 0n;
    }
  };
  /** The bot (checker) sponsors rent and co-signs; the contributor signs for the bond. */
  const open = async (
    kp: Keypair,
    pr: number,
    opts: { via?: UnicornMeshClient; maxPrice?: bigint; skipExistingCheck?: boolean } = {},
  ) => {
    const via = opts.via ?? checker;
    const maxPrice = opts.maxPrice ?? (await checker.quoteBond(policy, kp.publicKey));
    const { ix, bond } = await via.openBondIx({
      policy,
      contributor: kp.publicKey,
      checker: via.wallet,
      prNumber: pr,
      prUrl: `https://github.com/acme/indexer/pull/${pr}`,
      headSha: SHA,
      maxPrice,
      skipExistingCheck: opts.skipExistingCheck,
    });
    await via.sendWith([ix], [kp]);
    return bond;
  };
  const verdict = async (bond: PublicKey, v: "pass" | "slop" | "unsure") =>
    checker.send([await checker.recordVerdictIx(bond, v, report(`${bond}:${v}`), `https://patchbond.dev/v/${bond}`)]);
  const send = async (c: UnicornMeshClient, ixs: Promise<TransactionInstruction[]>) => c.send(await ixs);
  const waitUntil = async (unix: number) => {
    for (let i = 0; i < 60; i++) {
      const t = await connection.getBlockTime(await connection.getSlot("confirmed"));
      if (t !== null && t > unix) return;
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error("cluster clock did not advance");
  };

  before(async () => {
    for (const kp of [maintainerKp, checkerKp, aliceKp, bobKp, spammerKp, outsiderKp]) {
      const sig = await connection.requestAirdrop(kp.publicKey, 2 * LAMPORTS_PER_SOL);
      await connection.confirmTransaction(sig, "confirmed");
    }
    mint = await createMint(connection, payer, payer.publicKey, null, 6, undefined, CONFIRMED);
    for (const kp of [aliceKp, bobKp, spammerKp]) {
      const ata = await getOrCreateAssociatedTokenAccount(connection, payer, mint, kp.publicKey, false, "confirmed", CONFIRMED);
      await mintTo(connection, payer, mint, ata.address, payer, USDC(100), [], CONFIRMED);
    }
    await maintainer.send([
      await maintainer.registerProjectIx({
        name: "acme/indexer",
        repoUrl: "https://github.com/acme/indexer",
        license: "MIT",
        description: "Open-source indexer",
        fundingGoal: 0n,
      }),
    ]);
  });

  describe("policy", () => {
    it("needs a project profile", async () => {
      const { ix } = await outsider.createBondPolicyIx({ ...policyInput(), mint });
      await expectError(outsider.send([ix]), "AccountNotInitialized");
    });

    it("rejects invalid pricing (discount above 90%)", async () => {
      const bad = policyInput();
      bad.pricing = { ...bad.pricing, maxDiscountBps: 9_500 };
      const { ix } = await maintainer.createBondPolicyIx({ ...bad, mint });
      await expectError(maintainer.send([ix]), "InvalidBondPricing");
    });

    it("maintainer creates the repo's bond policy", async () => {
      const r = await maintainer.createBondPolicyIx({ ...policyInput(), mint });
      await maintainer.send([r.ix]);
      policy = r.policy;
      const p = (await maintainer.fetchBondPolicy(policy))!;
      expect(p.maintainer.equals(maintainerKp.publicKey)).to.eq(true);
      expect(p.checker.equals(checkerKp.publicKey)).to.eq(true);
      expect(p.decisionWindowSecs).to.eq(7 * 86_400);
      expect(p.active).to.eq(true);
    });
  });

  describe("opening bonds", () => {
    it("a newcomer on a quiet repo pays the base price", async () => {
      const before = await balance(aliceKp.publicKey);
      const bond = await open(aliceKp, 101);
      const b = (await checker.fetchBond(bond))!;
      expect(b.amount).to.eq(USDC("0.5"));
      expect(b.status).to.eq("open");
      expect(b.headSha).to.eq(SHA);
      expect(before - (await balance(aliceKp.publicKey))).to.eq(USDC("0.5"));
      const c = (await checker.fetchContributor(aliceKp.publicKey))!;
      expect(c.openBonds).to.eq(1);
    });

    it("the same PR cannot be bonded twice", async () => {
      await expectError(open(bobKp, 101), "PR #101 already has a bond");
      // On-chain guard: the bond PDA's `init` fails because it already exists.
      await expectError(open(bobKp, 101, { skipExistingCheck: true }), "invalid instruction data");
      expect((await checker.fetchBond(checker.bondPda(policy, 101)))!.contributor.equals(aliceKp.publicKey)).to.eq(true);
    });

    it("the checker must co-sign (it vouches the wallet wrote the PR)", async () => {
      await expectError(open(bobKp, 102, { via: fakeChecker, maxPrice: USDC(20) }), "Unauthorized");
    });

    it("refuses a price above the contributor's limit", async () => {
      await expectError(open(bobKp, 102, { maxPrice: 1n }), "BondPriceAboveLimit");
    });

    it("a busier repo costs more for every newcomer", async () => {
      const bond = await open(bobKp, 102);
      expect((await checker.fetchBond(bond))!.amount).to.eq(USDC("0.625")); // 1 open × +25%
    });
  });

  describe("only the maintainer can take money", () => {
    const pr101 = () => checker.bondPda(policy, 101);

    it("the checker cannot forfeit", async () => {
      await expectError(send(checker, checker.forfeitBondIxs(pr101(), "slop")), "Unauthorized");
    });

    it("a forfeit needs a reason", async () => {
      await expectError(send(maintainer, maintainer.forfeitBondIxs(pr101(), "  ")), "ReasonRequired");
    });

    it("the maintainer cannot forfeit without a Slop/Unsure verdict", async () => {
      await expectError(send(maintainer, maintainer.forfeitBondIxs(pr101(), "looks bad")), "ForfeitNeedsVerdict");
    });

    it("strangers cannot refund before a Pass verdict or the deadline", async () => {
      await expectError(send(outsider, outsider.refundBondIxs(pr101())), "RefundNotAllowedYet");
    });
  });

  describe("real work gets every cent back", () => {
    it("after a Pass verdict anyone can refund, and the note is not theirs to write", async () => {
      const bond = checker.bondPda(policy, 101);
      const before = await balance(aliceKp.publicKey);
      await verdict(bond, "pass");
      await send(outsider, outsider.refundBondIxs(bond, "I wrote this"));
      const b = (await checker.fetchBond(bond))!;
      expect(b.status).to.eq("refunded");
      expect(b.verdict).to.eq("pass");
      expect(b.decisionNote).to.eq("");
      expect((await balance(aliceKp.publicKey)) - before).to.eq(USDC("0.5"));
      const c = (await checker.fetchContributor(aliceKp.publicKey))!;
      expect(c.refunded).to.eq(1);
      expect(c.openBonds).to.eq(0);
    });

    it("a refund is reputation: the contributor's next bond is cheaper", async () => {
      const bond = await open(aliceKp, 103);
      // 0.5 × (1 − 10%) × (1 + 1 open on repo × 25%) = 0.5625
      expect((await checker.fetchBond(bond))!.amount).to.eq(USDC("0.5625"));
    });

    it("cannot dispute a bond with no Slop/Unsure verdict", async () => {
      const alice = clientFor(aliceKp);
      await expectError(alice.send([await alice.disputeVerdictIx(checker.bondPda(policy, 103))]), "NothingToDispute");
    });

    it("the maintainer can refund at any time (merged or waived), with a note", async () => {
      const bond = checker.bondPda(policy, 103);
      await send(maintainer, maintainer.refundBondIxs(bond, "merged, thanks"));
      const b = (await checker.fetchBond(bond))!;
      expect(b.status).to.eq("refunded");
      expect(b.decisionNote).to.eq("merged, thanks");
      expect(b.closedBy.equals(maintainerKp.publicKey)).to.eq(true);
    });

    it("a settled bond cannot be settled again", async () => {
      await expectError(send(maintainer, maintainer.refundBondIxs(checker.bondPda(policy, 103))), "BondNotOpen");
    });
  });

  describe("clear slop pays the project", () => {
    it("Slop verdict + maintainer forfeit sends the bond to the forfeit recipient", async () => {
      const bond = await open(spammerKp, 104);
      const amount = (await checker.fetchBond(bond))!.amount;
      await verdict(bond, "slop");
      await send(maintainer, maintainer.forfeitBondIxs(bond, "calls parseConfigV2(), which does not exist"));
      const b = (await checker.fetchBond(bond))!;
      expect(b.status).to.eq("forfeited");
      expect(b.decisionNote).to.include("does not exist");
      expect(await balance(treasuryKp.publicKey)).to.eq(amount);
      expect((await checker.fetchContributor(spammerKp.publicKey))!.forfeited).to.eq(1);
    });

    it("a forfeit raises that contributor's price everywhere", async () => {
      const quoted = await checker.quoteBond(policy, spammerKp.publicKey);
      const fresh = await checker.quoteBond(policy, outsiderKp.publicKey);
      expect(quoted).to.eq(fresh * 2n); // +100% for one forfeit
      const bond = await open(spammerKp, 105);
      expect((await checker.fetchBond(bond))!.amount).to.eq(quoted);
    });

    it("flooding raises the flooder's own price", async () => {
      // spammer now has #105 open: +50% personal surge on top of the forfeit penalty
      const p = (await checker.fetchBondPolicy(policy))!;
      const c = (await checker.fetchContributor(spammerKp.publicKey))!;
      expect(c.openBonds).to.eq(1);
      const q = await checker.quoteBond(policy, spammerKp.publicKey);
      expect(q).to.eq(quoteBond(p.pricing, p.openBonds, c));
      expect(q > (await checker.quoteBond(policy, outsiderKp.publicKey)) * 2n).to.eq(true);
    });
  });

  describe("disputes", () => {
    const pr102 = () => checker.bondPda(policy, 102);

    it("a disputed verdict blocks forfeit until the checker re-runs", async () => {
      await verdict(pr102(), "unsure");
      const deadline = (await checker.fetchBond(pr102()))!.decisionDeadline;
      await bob.send([await bob.disputeVerdictIx(pr102())]);
      const b = (await checker.fetchBond(pr102()))!;
      expect(b.disputed).to.eq(true);
      expect(b.decisionDeadline).to.eq(deadline + 7 * 86_400);
      await expectError(send(maintainer, maintainer.forfeitBondIxs(pr102(), "unclear")), "FreshVerdictRequired");
    });

    it("only one dispute per bond", async () => {
      await expectError(bob.send([await bob.disputeVerdictIx(pr102())]), "AlreadyDisputed");
    });

    it("only the contributor can dispute", async () => {
      await expectError(outsider.send([await outsider.disputeVerdictIx(checker.bondPda(policy, 105))]), "Unauthorized");
    });

    it("a second-opinion Pass refunds the contributor", async () => {
      const before = await balance(bobKp.publicKey);
      await verdict(pr102(), "pass");
      await send(outsider, outsider.refundBondIxs(pr102()));
      expect((await balance(bobKp.publicKey)) - before).to.eq(USDC("0.625"));
      expect((await checker.fetchBond(pr102()))!.verdictCount).to.eq(2);
    });
  });

  describe("deadlines and pausing", () => {
    it("after the deadline the bond can only be refunded, by anyone", async () => {
      await maintainer.send([await maintainer.updateBondPolicyIx(policy, policyInput({ decisionWindowSecs: 2 }))]);
      const bond = await open(spammerKp, 106);
      await verdict(bond, "slop");
      await waitUntil((await checker.fetchBond(bond))!.decisionDeadline);
      await expectError(send(maintainer, maintainer.forfeitBondIxs(bond, "slop")), "DecisionWindowClosed");
      await send(outsider, outsider.refundBondIxs(bond));
      expect((await checker.fetchBond(bond))!.status).to.eq("refunded");
    });

    it("an open bond keeps the window it was opened with", async () => {
      const b = (await checker.fetchBond(checker.bondPda(policy, 105)))!;
      expect(b.decisionDeadline - b.openedAt).to.eq(7 * 86_400);
    });

    it("rejects a zero decision window", async () => {
      await expectError(
        maintainer.send([await maintainer.updateBondPolicyIx(policy, policyInput({ decisionWindowSecs: 0 }))]),
        "InvalidBondWindow",
      );
    });

    it("a paused policy accepts no new bonds", async () => {
      await maintainer.send([await maintainer.updateBondPolicyIx(policy, policyInput({ active: false }))]);
      await expectError(open(aliceKp, 107), "BondPolicyPaused");
    });

    it("only the maintainer can change the policy", async () => {
      await expectError(outsider.send([await outsider.updateBondPolicyIx(policy, policyInput())]), "Unauthorized");
    });
  });

  describe("ledger", () => {
    it("vault holds exactly the open bonds, and every unit is accounted for", async () => {
      const p = (await checker.fetchBondPolicy(policy))!;
      const vault = (await getAccount(connection, p.vault)).amount;
      expect(vault).to.eq(p.openAmount);
      expect(p.totalBonded).to.eq(p.totalRefunded + p.totalForfeited + p.openAmount);
      expect(p.openBonds).to.eq(1); // #105
      expect(p.bondCount).to.eq(6);
      expect(p.refundedCount).to.eq(4);
      expect(p.forfeitedCount).to.eq(1);
      const bonds = await checker.fetchBonds(policy);
      expect(bonds.map((b) => b.prNumber).sort()).to.deep.eq([101, 102, 103, 104, 105, 106]);
    });
  });
});
