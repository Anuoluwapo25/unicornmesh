import * as anchor from "@anchor-lang/core";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { createMint, getAccount, getAssociatedTokenAddressSync, getOrCreateAssociatedTokenAccount, mintTo, transferChecked } from "@solana/spl-token";
import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { expect } from "chai";

import { UnicornMeshClient, isOpenCall, toBaseUnits, type RecipientInput } from "../sdk/src";

const USDC = (n: number | string) => toBaseUnits(n);
const CONFIRMED = { commitment: "confirmed" as const };

async function expectError(p: Promise<unknown>, code: string, connection: anchor.web3.Connection) {
  try {
    await p;
  } catch (e: any) {
    const fetched = typeof e?.getLogs === "function" ? await e.getLogs(connection).catch(() => []) : [];
    const text = [String(e), e?.message, ...(e?.logs ?? []), ...(e?.transactionLogs ?? []), ...(fetched ?? [])].join("\n");
    expect(text, `expected error ${code}`).to.include(code);
    return;
  }
  expect.fail(`expected ${code}, but the transaction succeeded`);
}

/**
 * Open calls: a funder posts a grant without choosing a project, projects
 * apply, the funder selects one, the winner names its dependencies, and the
 * grant is funded through its escrow (the address x402 payments go to).
 */
describe("open calls and escrow (x402) funding", () => {
  const provider = AnchorProvider.env();
  anchor.setProvider(provider);
  const connection = provider.connection;
  const payer = (provider.wallet as Wallet).payer;
  const clientFor = (kp: Keypair) => new UnicornMeshClient(new AnchorProvider(connection, new Wallet(kp), { commitment: "confirmed" }));

  const funderKp = Keypair.generate();
  const alphaKp = Keypair.generate(); // applicant who wins
  const betaKp = Keypair.generate(); // applicant who doesn't
  const libKp = Keypair.generate(); // a dependency the winner names
  const outsiderKp = Keypair.generate();
  const funder = clientFor(funderKp);
  const alpha = clientFor(alphaKp);
  const beta = clientFor(betaKp);
  const outsider = clientFor(outsiderKp);
  let mint: PublicKey;
  let grant: PublicKey;

  const balance = async (owner: PublicKey) => {
    try {
      return (await getAccount(connection, getAssociatedTokenAddressSync(mint, owner, true))).amount;
    } catch {
      return 0n;
    }
  };
  /** What an x402 payment to the grant does on-chain: a USDC transfer into the grant's escrow. */
  const payEscrow = async (from: Keypair, amount: bigint) => {
    await funder.send([funder.createGrantEscrowAccountIx(grant, mint)]);
    const { token } = funder.grantEscrowAddresses(grant, mint);
    await transferChecked(connection, payer, getAssociatedTokenAddressSync(mint, from.publicKey), mint, token, from, amount, 6, [], CONFIRMED);
  };
  const split = (project: PublicKey): RecipientInput[] => [
    { wallet: project, bps: 8000, role: "project", label: "Alpha team" },
    { wallet: libKp.publicKey, bps: 2000, role: "dependency", label: "borsh-lite" },
  ];

  before(async () => {
    for (const kp of [funderKp, alphaKp, betaKp, outsiderKp]) {
      await connection.confirmTransaction(await connection.requestAirdrop(kp.publicKey, LAMPORTS_PER_SOL), "confirmed");
    }
    mint = await createMint(connection, payer, payer.publicKey, null, 6, undefined, CONFIRMED);
    for (const kp of [funderKp, outsiderKp]) {
      const ata = await getOrCreateAssociatedTokenAccount(connection, payer, mint, kp.publicKey, false, "confirmed", CONFIRMED);
      await mintTo(connection, payer, mint, ata.address, payer, USDC(100), [], CONFIRMED);
    }
  });

  it("a funder posts an open call: milestones and amounts, no project yet", async () => {
    const r = await funder.createOpenCallIxs({
      name: "Solana indexer: open call",
      description: "We fund whoever ships the best indexer",
      mint,
      milestones: [
        { title: "Indexer v1", description: "Ship it", amount: USDC(30) },
        { title: "Docs", description: "Write them", amount: USDC(20) },
      ],
    });
    await funder.send(r.ixs);
    grant = r.grant;
    const g = (await funder.fetchGrant(grant))!;
    expect(isOpenCall(g)).to.eq(true);
    expect(g.totalAllocated).to.eq(USDC(50));
  });

  it("cannot be funded or given a payment split before a project is chosen", async () => {
    const m0 = funder.milestonePda(grant, 0);
    await expectError(funder.send([await funder.registerDistributionIx(grant, m0, split(alphaKp.publicKey))]), "ProjectRecipientMissing", connection);
    await expectError(funder.send([await funder.depositIx(grant, mint, USDC(50), 2)]), "DistributionMissing", connection);
  });

  it("projects apply with a pitch and their repo; one application per wallet", async () => {
    await alpha.send([await alpha.applyIx(grant, { repoUrl: "https://github.com/alpha/indexer", pitch: "We already index 2M accounts a day." })]);
    await beta.send([await beta.applyIx(grant, { repoUrl: "https://github.com/beta/idx", pitch: "Fresh rewrite in Rust." })]);
    // The application account already exists, so creating it again fails at the system program.
    await expectError(alpha.send([await alpha.applyIx(grant, { repoUrl: "x", pitch: "again" })]), "invalid instruction data", connection);
    const apps = await funder.fetchApplications(grant);
    expect(apps.map((a) => a.pitch)).to.deep.eq(["We already index 2M accounts a day.", "Fresh rewrite in Rust."]);
    expect(apps.every((a) => a.status === "pending")).to.eq(true);
  });

  it("the funder cannot apply to their own grant", async () => {
    await expectError(funder.send([await funder.applyIx(grant, { repoUrl: "x", pitch: "me" })]), "Unauthorized", connection);
  });

  it("only the funder picks the winner", async () => {
    await expectError(outsider.send([await outsider.selectApplicantIx(grant, alphaKp.publicKey)]), "Unauthorized", connection);
  });

  it("the funder selects an applicant: it becomes the grant's project, and the call closes", async () => {
    const nonceBefore = (await funder.fetchGrant(grant))!.configNonce;
    await funder.send([await funder.selectApplicantIx(grant, alphaKp.publicKey)]);
    const g = (await funder.fetchGrant(grant))!;
    expect(g.project.equals(alphaKp.publicKey)).to.eq(true);
    expect(g.repoUrl).to.eq("https://github.com/alpha/indexer");
    expect(g.configNonce).to.eq(nonceBefore + 1);
    const apps = await funder.fetchApplications(grant);
    expect(apps.find((a) => a.applicant.equals(alphaKp.publicKey))!.status).to.eq("selected");
    await expectError(funder.send([await funder.selectApplicantIx(grant, betaKp.publicKey)]), "NotOpenCall", connection);
    await expectError(outsider.send([await outsider.applyIx(grant, { repoUrl: "x", pitch: "late" })]), "NotOpenCall", connection);
  });

  it("the winning project names its own dependencies in the payment split", async () => {
    for (const i of [0, 1]) {
      await alpha.send([await alpha.registerDistributionIx(grant, alpha.milestonePda(grant, i), split(alphaKp.publicKey))]);
    }
    expect((await funder.fetchGrant(grant))!.configuredCount).to.eq(2);
  });

  it("escrow money that can't fund the grant goes back to the funder, and only to the funder", async () => {
    const nonce = (await funder.fetchGrant(grant))!.configNonce;
    await payEscrow(outsiderKp, USDC(10)); // too little to activate a 50 USDC grant
    await expectError(outsider.send([await outsider.fundFromEscrowIx(grant, nonce)]), "InsufficientFunds", connection);
    const before = await balance(funderKp.publicKey);
    await outsider.send(await outsider.reclaimGrantEscrowIxs(grant));
    expect((await balance(funderKp.publicKey)) - before).to.eq(USDC(10));
  });

  it("escrow funding obeys the reviewed configuration: a stale nonce is refused", async () => {
    const nonce = (await funder.fetchGrant(grant))!.configNonce;
    await payEscrow(funderKp, USDC(50));
    await expectError(outsider.send([await outsider.fundFromEscrowIx(grant, nonce - 1)]), "ConfigChanged", connection);
  });

  it("paid escrow activates the grant, and on approval everyone is paid to their own wallet", async () => {
    const nonce = (await funder.fetchGrant(grant))!.configNonce;
    await outsider.send([await outsider.fundFromEscrowIx(grant, nonce)]);
    const g = (await funder.fetchGrant(grant))!;
    expect(g.status).to.eq("active");
    expect(g.totalDeposited).to.eq(USDC(50));

    const m0 = funder.milestonePda(grant, 0);
    await alpha.send([await alpha.submitMilestoneIx(grant, m0, "https://github.com/alpha/indexer/pull/1", "Shipped", new Uint8Array(32))]);
    await funder.approveAndRelease(grant, m0, "Great work");
    expect(await balance(alphaKp.publicKey)).to.eq(USDC(24)); // 80% of 30
    expect(await balance(libKp.publicKey)).to.eq(USDC(6)); // 20% of 30
  });
});
