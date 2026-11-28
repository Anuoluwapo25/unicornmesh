import * as anchor from "@anchor-lang/core";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { createMint, getAccount, getAssociatedTokenAddressSync, getOrCreateAssociatedTokenAccount, mintTo, transferChecked } from "@solana/spl-token";
import { Keypair, LAMPORTS_PER_SOL, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { expect } from "chai";

import { UnicornMeshClient, toBaseUnits } from "../sdk/src";

const USDC = (n: number | string) => toBaseUnits(n);
const SHA = "b".repeat(40);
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
 * Pre-paid bonds: a contributor (typically an AI agent paying over x402) sends
 * USDC to a deposit address derived from (policy, PR, their wallet). The money
 * can only become their bond for that PR, or go back to them.
 */
describe("patchbond deposits (x402 bonds)", () => {
  const provider = AnchorProvider.env();
  anchor.setProvider(provider);
  const connection = provider.connection;
  const payer = (provider.wallet as Wallet).payer;
  const clientFor = (kp: Keypair) => new UnicornMeshClient(new AnchorProvider(connection, new Wallet(kp), { commitment: "confirmed" }));

  const maintainerKp = Keypair.generate();
  const checkerKp = Keypair.generate();
  const agentKp = Keypair.generate(); // the paying contributor (an AI agent)
  const otherKp = Keypair.generate();
  const maintainer = clientFor(maintainerKp);
  const checker = clientFor(checkerKp);
  const stranger = clientFor(otherKp);
  let mint: PublicKey;
  let policy: PublicKey;

  const balance = async (owner: PublicKey) => {
    try {
      return (await getAccount(connection, getAssociatedTokenAddressSync(mint, owner, true))).amount;
    } catch {
      return 0n;
    }
  };
  /** What an x402 payment does on-chain: a plain USDC transfer into the deposit account. */
  const deposit = async (from: Keypair, pr: number, amount: bigint, forWallet = from.publicKey) => {
    await checker.send([checker.createDepositAccountIx(policy, mint, pr, forWallet)]);
    const { token } = checker.depositAddresses(policy, mint, pr, forWallet);
    await transferChecked(connection, payer, getAssociatedTokenAddressSync(mint, from.publicKey), mint, token, from, amount, 6, [], CONFIRMED);
    return token;
  };
  const open = async (via: UnicornMeshClient, contributor: PublicKey, pr: number, maxPrice = USDC(20)) => {
    const { ixs, bond } = await via.openBondFromDepositIx({ policy, contributor, prNumber: pr, prUrl: `https://github.com/acme/x/pull/${pr}`, headSha: SHA, maxPrice });
    await via.send(ixs as TransactionInstruction[]);
    return bond;
  };

  before(async () => {
    for (const kp of [maintainerKp, checkerKp, agentKp, otherKp]) {
      await connection.confirmTransaction(await connection.requestAirdrop(kp.publicKey, LAMPORTS_PER_SOL), "confirmed");
    }
    mint = await createMint(connection, payer, payer.publicKey, null, 6, undefined, CONFIRMED);
    for (const kp of [agentKp, otherKp]) {
      const ata = await getOrCreateAssociatedTokenAccount(connection, payer, mint, kp.publicKey, false, "confirmed", CONFIRMED);
      await mintTo(connection, payer, mint, ata.address, payer, USDC(10), [], CONFIRMED);
    }
    await maintainer.send([
      await maintainer.registerProjectIx({ name: "acme/x", repoUrl: "https://github.com/acme/x", license: "MIT", description: "x", fundingGoal: 0n }),
    ]);
    const r = await maintainer.createBondPolicyIx({
      mint,
      checker: checkerKp.publicKey,
      forfeitRecipient: maintainerKp.publicKey,
      pricing: { baseAmount: USDC("0.5"), maxAmount: USDC(20), repoSurgeBps: 2500, personalSurgeBps: 5000, forfeitPenaltyBps: 10000, reputationDiscountBps: 1000, maxDiscountBps: 5000 },
    });
    await maintainer.send([r.ix]);
    policy = r.policy;
  });

  it("a paid deposit becomes the payer's bond; the agent never signs a program transaction", async () => {
    const before = await balance(agentKp.publicKey);
    const dep = await deposit(agentKp, 1, USDC("0.5"));
    const bond = await open(checker, agentKp.publicKey, 1);
    const b = (await checker.fetchBond(bond))!;
    expect(b.contributor.equals(agentKp.publicKey)).to.eq(true);
    expect(b.amount).to.eq(USDC("0.5"));
    expect(b.status).to.eq("open");
    expect((await getAccount(connection, dep)).amount).to.eq(0n);
    expect(before - (await balance(agentKp.publicKey))).to.eq(USDC("0.5"));
    const p = (await checker.fetchBondPolicy(policy))!;
    expect((await getAccount(connection, p.vault)).amount).to.eq(p.openAmount);
  });

  it("anything paid above the price goes straight back to the payer", async () => {
    const before = await balance(agentKp.publicKey);
    const quote = await checker.quoteBond(policy, agentKp.publicKey);
    await deposit(agentKp, 2, quote + USDC(1));
    await open(checker, agentKp.publicKey, 2);
    expect(before - (await balance(agentKp.publicKey))).to.eq(quote);
  });

  it("refuses a deposit that doesn't cover the bond", async () => {
    await deposit(agentKp, 3, USDC("0.1"));
    await expectError(open(checker, agentKp.publicKey, 3), "DepositTooSmall", connection);
  });

  it("only the policy's checker can open a bond from a deposit", async () => {
    await expectError(open(stranger, agentKp.publicKey, 3), "Unauthorized", connection);
  });

  it("nobody can spend someone else's deposit: the payer is bound by the address", async () => {
    // The agent's deposit for PR 3 sits at an address derived from the agent's wallet.
    // Claiming it for another contributor derives a different address, so the program refuses.
    const { token: agentsDeposit } = checker.depositAddresses(policy, mint, 3, agentKp.publicKey);
    const { ixs } = await checker.openBondFromDepositIx({ policy, contributor: otherKp.publicKey, prNumber: 3, prUrl: "u", headSha: SHA, maxPrice: USDC(20) });
    const ix = ixs[1] as TransactionInstruction;
    const depositIdx = ix.keys.findIndex((k) => k.pubkey.equals(checker.depositAddresses(policy, mint, 3, otherKp.publicKey).token));
    ix.keys[depositIdx] = { ...ix.keys[depositIdx], pubkey: agentsDeposit };
    await expectError(checker.send([ixs[0] as TransactionInstruction, ix]), "InvalidTokenAccount", connection);
  });

  it("a deposit for one PR cannot fund another PR", async () => {
    const { token: forPr3 } = checker.depositAddresses(policy, mint, 3, agentKp.publicKey);
    const { ixs } = await checker.openBondFromDepositIx({ policy, contributor: agentKp.publicKey, prNumber: 4, prUrl: "u", headSha: SHA, maxPrice: USDC(20) });
    const ix = ixs[1] as TransactionInstruction;
    const idx = ix.keys.findIndex((k) => k.pubkey.equals(checker.depositAddresses(policy, mint, 4, agentKp.publicKey).token));
    ix.keys[idx] = { ...ix.keys[idx], pubkey: forPr3 };
    await expectError(checker.send([ixs[0] as TransactionInstruction, ix]), "InvalidTokenAccount", connection);
  });

  it("anyone can send a deposit back, but only to the person who made it", async () => {
    const before = await balance(agentKp.publicKey);
    await stranger.send(await stranger.reclaimDepositIxs(policy, 3, agentKp.publicKey));
    expect((await balance(agentKp.publicKey)) - before).to.eq(USDC("0.1"));
    // Trying to send someone's deposit to yourself fails: your address derives a different deposit.
    await deposit(agentKp, 5, USDC("0.3"));
    const ixs = await stranger.reclaimDepositIxs(policy, 5, otherKp.publicKey);
    const ix = ixs[1];
    const idx = ix.keys.findIndex((k) => k.pubkey.equals(stranger.depositAddresses(policy, mint, 5, otherKp.publicKey).token));
    ix.keys[idx] = { ...ix.keys[idx], pubkey: stranger.depositAddresses(policy, mint, 5, agentKp.publicKey).token };
    await expectError(stranger.send(ixs), "InvalidTokenAccount", connection);
  });

  it("a bond opened from a deposit follows the normal rules: Pass refunds to the payer", async () => {
    const bond = checker.bondPda(policy, 1);
    const before = await balance(agentKp.publicKey);
    await checker.send([await checker.recordVerdictIx(bond, "pass", new Uint8Array(32), "https://x")]);
    await stranger.send(await stranger.refundBondIxs(bond));
    expect((await balance(agentKp.publicKey)) - before).to.eq(USDC("0.5"));
  });
});
