/**
 * x402 demo: an AI agent pays its own PatchBond bond with one HTTP call.
 * Real program, real transactions, the official x402 client and server; only
 * GitHub is simulated.
 *
 *   RPC_URL=https://api.devnet.solana.com yarn demo:x402   # live devnet program
 *   yarn demo:x402                                        # local validator
 */
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { createKeyPairSignerFromBytes } from "@solana/kit";
import { createMint, getAccount, getAssociatedTokenAddressSync, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { UnicornMeshClient, fromBaseUnits, toBaseUnits } from "@unicornmesh/sdk";
import { decodePaymentResponseHeader, wrapFetchWithPaymentFromConfig } from "@x402/fetch";
import { toClientSvmSigner } from "@x402/svm";
import { ExactSvmScheme } from "@x402/svm/exact/client";
import { readFileSync } from "fs";
import { NextRequest } from "next/server";
import { homedir } from "os";
import { join } from "path";

import { PatchBondBot, SOLANA_NETWORKS, VERDICT_MARKER, createBondPaymentServer, createX402BondHandler, type ChangedFile } from "../patchbond/src";
import { FakeGitHub } from "../patchbond/src/fake-github";

const RPC = process.env.RPC_URL ?? "http://127.0.0.1:8899";
const LOCAL = /127\.0\.0\.1|localhost/.test(RPC);
const CLUSTER = LOCAL ? `custom&customUrl=${encodeURIComponent(RPC)}` : "devnet";
const explorer = (k: "tx" | "address", v: string) => `https://explorer.solana.com/${k}/${v}?cluster=${CLUSTER}`;
const NETWORK = SOLANA_NETWORKS.devnet; // the local validator stands in for devnet
const REPO = "acme/indexer-agents";
const C = { dim: "\x1b[2m", bold: "\x1b[1m", green: "\x1b[32m", yellow: "\x1b[33m", cyan: "\x1b[36m", reset: "\x1b[0m" };
const say = (s = "") => console.log(s);
const head = (s: string) => say(`\n${C.bold}${C.cyan}━━ ${s} ${"━".repeat(Math.max(0, 66 - s.length))}${C.reset}`);
const usdc = (v: bigint) => `${fromBaseUnits(v)} USDC`;

async function main() {
  const connection = new Connection(RPC, "confirmed");
  try {
    await connection.getVersion();
  } catch {
    throw new Error(`No RPC at ${RPC}.`);
  }
  const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(join(homedir(), ".config/solana/id.json"), "utf8"))));
  const clientFor = (kp: Keypair) => new UnicornMeshClient(new AnchorProvider(connection, new Wallet(kp), { commitment: "confirmed" }));

  head("Setup");
  const [maintainerKp, checkerKp, agentKp] = [Keypair.generate(), Keypair.generate(), Keypair.generate()];
  const fund = new Transaction();
  for (const [kp, sol] of [[maintainerKp, 0.05], [checkerKp, 0.1]] as const) {
    fund.add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: kp.publicKey, lamports: Math.round(sol * LAMPORTS_PER_SOL) }));
  }
  await sendAndConfirmTransaction(connection, fund, [payer], { commitment: "confirmed" });
  const mint = await createMint(connection, payer, payer.publicKey, null, 6, undefined, { commitment: "confirmed" });
  const ata = await getOrCreateAssociatedTokenAccount(connection, payer, mint, agentKp.publicKey, false, "confirmed", { commitment: "confirmed" });
  await mintTo(connection, payer, mint, ata.address, payer, toBaseUnits(5), [], { commitment: "confirmed" });
  const balance = async (o: PublicKey) => (await getAccount(connection, getAssociatedTokenAddressSync(mint, o, true))).amount;

  const maintainer = clientFor(maintainerKp);
  await maintainer.send([await maintainer.registerProjectIx({ name: REPO, repoUrl: `https://github.com/${REPO}`, license: "MIT", description: "x", fundingGoal: 0n })]);
  const { ix, policy } = await maintainer.createBondPolicyIx({
    mint,
    checker: checkerKp.publicKey,
    forfeitRecipient: maintainerKp.publicKey,
    pricing: { baseAmount: toBaseUnits("0.5"), maxAmount: toBaseUnits(20), repoSurgeBps: 2500, personalSurgeBps: 5000, forfeitPenaltyBps: 10000, reputationDiscountBps: 1000, maxDiscountBps: 5000 },
  });
  await maintainer.send([ix]);
  say(`Maintainer protects ${C.bold}${REPO}${C.reset} with PatchBond.`);
  say(`AI agent wallet ${agentKp.publicKey.toBase58()}: ${C.bold}${usdc(await balance(agentKp.publicKey))}, 0 SOL${C.reset}`);

  const gh = new FakeGitHub();
  const bot = new PatchBondBot({ github: gh, client: clientFor(checkerKp), checker: checkerKp, anthropic: null, publicUrl: "https://unicornmesh.app", explorer });
  const pending: Promise<unknown>[] = [];
  const server = await createBondPaymentServer(checkerKp, { network: NETWORK, rpcUrl: RPC });
  const handler = createX402BondHandler(bot, server, { network: NETWORK, onPaid: (work) => void pending.push(work()) });
  const routeFetch = (async (input: string | URL | Request, init?: RequestInit) =>
    handler(new NextRequest(input as string, init as ConstructorParameters<typeof NextRequest>[1]))) as typeof fetch;

  head("An AI agent opens a pull request");
  const files: ChangedFile[] = [
    { path: "src/util.ts", status: "modified", additions: 1, deletions: 0, patch: "@@ -1,1 +1,2 @@\n context\n+export const half = (n: number) => clamp(n / 2, 0, n);" },
  ];
  const pull = gh.openPr(REPO, {
    number: 7,
    title: "Add half()",
    author: "coding-agent[bot]",
    headSha: "c".repeat(40),
    files,
    snapshot: { sha: "c".repeat(40), truncated: false, files: new Map([["src/util.ts", "export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));\n"]]) },
  });
  await bot.onPullOpened(REPO, pull);
  say(`   bot: "a refundable bond is needed" (with an x402 link for agents)`);
  await bot.onComment(REPO, 7, gh.comment(REPO, 7, "coding-agent[bot]", `/patchbond wallet ${agentKp.publicKey.toBase58()}`));
  say(`   agent comments /patchbond wallet ${agentKp.publicKey.toBase58().slice(0, 8)}…`);

  const url = `https://unicornmesh.app/api/patchbond/x402/${REPO}/7?wallet=${agentKp.publicKey.toBase58()}`;
  head("GET the bond URL, no payment yet");
  const unpaid = await routeFetch(url);
  const required = JSON.parse(Buffer.from(unpaid.headers.get("payment-required") ?? "", "base64").toString());
  const a = required.accepts[0];
  say(`   ${C.yellow}HTTP ${unpaid.status} Payment Required${C.reset}`);
  say(`   pay ${C.bold}${usdc(BigInt(a.amount))}${C.reset} on ${a.network} to ${a.payTo}`);
  say(`   ${C.dim}that address is the agent's own escrow: the program lets the money become only this agent's bond, or go back to it${C.reset}`);

  head("The agent pays with its x402 client");
  const signer = toClientSvmSigner(await createKeyPairSignerFromBytes(agentKp.secretKey));
  const agentFetch = wrapFetchWithPaymentFromConfig(routeFetch, {
    schemes: [{ network: NETWORK, client: new ExactSvmScheme(signer, { rpcUrl: RPC }) }],
    spendControls: { allowedAssets: [{ network: NETWORK, asset: mint.toBase58(), maxAmountPerPayment: toBaseUnits(2).toString() }] },
  });
  const paid = await agentFetch(url);
  const settled = decodePaymentResponseHeader(paid.headers.get("payment-response") ?? "");
  say(`   ${C.green}HTTP ${paid.status}${C.reset} · paid in tx ${settled.transaction}`);
  if (!LOCAL) say(`   ${C.dim}${explorer("tx", settled.transaction)}${C.reset}`);
  await Promise.all(pending.splice(0));

  head("Bond opens, checks run, real work gets every cent back");
  const b = (await bot.cfg.client.fetchBond(bot.cfg.client.bondPda(policy, 7)))!;
  const verdict = gh.pr(REPO, 7).comments.find((c) => c.body.startsWith(VERDICT_MARKER))!;
  say(`   ${verdict.body.split("\n")[1]}`);
  say(`   bond ${b.address.toBase58()}: contributor = the agent, verdict ${b.verdict}, ${C.bold}${b.status}${C.reset}`);
  if (!LOCAL) say(`   ${C.dim}${explorer("address", b.address.toBase58())}${C.reset}`);
  say(`   agent wallet: ${C.bold}${usdc(await balance(agentKp.publicKey))}, ${(await connection.getBalance(agentKp.publicKey)) / LAMPORTS_PER_SOL} SOL${C.reset}`);
  const ok = b.status === "refunded" && (await balance(agentKp.publicKey)) === toBaseUnits(5) && (await connection.getBalance(agentKp.publicKey)) === 0;
  say(ok ? `   ${C.green}✔ paid over HTTP, held in escrow, refunded in full, never needed SOL${C.reset}` : "   ✖ unexpected result");
  if (!ok) process.exit(1);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
