/**
 * Open-call demo: a funder posts a grant without choosing a project, projects
 * apply, the funder picks one, the winner names its dependencies, a sponsor
 * funds it with one HTTP call over x402, and an approved milestone pays every
 * wallet at once. Real program and x402 client; nothing simulated except the
 * HTTP hop, which calls the route handler in-process.
 *
 *   RPC_URL=https://api.devnet.solana.com yarn demo:opencall
 *   yarn demo:opencall                                  # local validator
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

import { SOLANA_NETWORKS, createBondPaymentServer, createX402GrantFundingHandler } from "../patchbond/src";

const RPC = process.env.RPC_URL ?? "http://127.0.0.1:8899";
const LOCAL = /127\.0\.0\.1|localhost/.test(RPC);
const APP = process.env.APP_URL ?? "http://localhost:3000";
const CLUSTER = LOCAL ? `custom&customUrl=${encodeURIComponent(RPC)}` : "devnet";
const explorer = (k: "tx" | "address", v: string) => `https://explorer.solana.com/${k}/${v}?cluster=${CLUSTER}`;
const NETWORK = SOLANA_NETWORKS.devnet;
const C = { dim: "\x1b[2m", bold: "\x1b[1m", green: "\x1b[32m", yellow: "\x1b[33m", cyan: "\x1b[36m", reset: "\x1b[0m" };
const say = (s = "") => console.log(s);
const head = (s: string) => say(`\n${C.bold}${C.cyan}━━ ${s} ${"━".repeat(Math.max(0, 66 - s.length))}${C.reset}`);
const usdc = (v: bigint) => `${fromBaseUnits(v)} USDC`;

async function main() {
  const connection = new Connection(RPC, "confirmed");
  await connection.getVersion();
  const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(join(homedir(), ".config/solana/id.json"), "utf8"))));
  const clientFor = (kp: Keypair) => new UnicornMeshClient(new AnchorProvider(connection, new Wallet(kp), { commitment: "confirmed" }));
  const [funderKp, alphaKp, betaKp, libKp, sponsorKp, serverKp] = Array.from({ length: 6 }, () => Keypair.generate());

  const fund = new Transaction();
  for (const [kp, sol] of [[funderKp, 0.05], [alphaKp, 0.06], [betaKp, 0.02], [serverKp, 0.05]] as const) {
    fund.add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: kp.publicKey, lamports: Math.round(sol * LAMPORTS_PER_SOL) }));
  }
  await sendAndConfirmTransaction(connection, fund, [payer], { commitment: "confirmed" });
  const mint = await createMint(connection, payer, payer.publicKey, null, 6, undefined, { commitment: "confirmed" });
  const sponsorAta = await getOrCreateAssociatedTokenAccount(connection, payer, mint, sponsorKp.publicKey, false, "confirmed", { commitment: "confirmed" });
  await mintTo(connection, payer, mint, sponsorAta.address, payer, toBaseUnits(100), [], { commitment: "confirmed" });
  const balance = async (o: PublicKey) => {
    try {
      return (await getAccount(connection, getAssociatedTokenAddressSync(mint, o, true))).amount;
    } catch {
      return 0n;
    }
  };
  const [funder, alpha, beta, server] = [funderKp, alphaKp, betaKp, serverKp].map(clientFor);

  head("1 · A funder posts an open call");
  const oc = await funder.createOpenCallIxs({
    name: "A faster Solana account indexer",
    description: "Open call: index every program account within one slot, with a public API.",
    mint,
    milestones: [
      { title: "Indexer v1", description: "Ship the indexer", amount: toBaseUnits(30) },
      { title: "Public API and docs", description: "Make it usable", amount: toBaseUnits(20) },
    ],
  });
  await funder.send(oc.ixs);
  say(`   50 USDC over 2 milestones · no project chosen yet`);
  say(`   ${C.dim}${APP}/grants/${oc.grant.toBase58()}${C.reset}`);

  head("2 · Projects apply");
  await alpha.send([await alpha.applyIx(oc.grant, { repoUrl: "https://github.com/alpha-labs/turbo-indexer", pitch: "We already index 2M accounts a day for three wallets. v1 in four weeks." })]);
  await beta.send([await beta.applyIx(oc.grant, { repoUrl: "https://github.com/beta/indexer-rs", pitch: "A fresh rewrite in Rust with Geyser streaming." })]);
  for (const a of await funder.fetchApplications(oc.grant)) say(`   ${a.repoUrl.replace("https://github.com/", "")}: "${a.pitch}"`);

  head("3 · The funder picks one");
  await funder.send([await funder.selectApplicantIx(oc.grant, alphaKp.publicKey)]);
  say(`   ${C.green}✔ alpha-labs/turbo-indexer selected${C.reset}: its wallet is now the grant's project`);

  head("4 · The winner names the code it depends on");
  const split = [
    { wallet: alphaKp.publicKey, bps: 8000, role: "project" as const, label: "Alpha team" },
    { wallet: libKp.publicKey, bps: 2000, role: "dependency" as const, label: "borsh-lite" },
  ];
  for (const i of [0, 1]) await alpha.send([await alpha.registerDistributionIx(oc.grant, alpha.milestonePda(oc.grant, i), split)]);
  say(`   every payment: 80% Alpha team · 20% borsh-lite (an upstream library)`);

  head("5 · A sponsor funds it with one HTTP call (x402)");
  const payServer = await createBondPaymentServer(serverKp, { network: NETWORK, rpcUrl: RPC });
  const pending: Promise<unknown>[] = [];
  const handler = createX402GrantFundingHandler(server, payServer, { network: NETWORK, onPaid: (work) => void pending.push(work()) });
  const route = (async (input: string | URL | Request, init?: RequestInit) =>
    handler(new NextRequest(input as string, init as ConstructorParameters<typeof NextRequest>[1]))) as typeof fetch;
  const url = `${APP}/api/grants/${oc.grant.toBase58()}/x402`;
  const unpaid = await route(url);
  const a = JSON.parse(Buffer.from(unpaid.headers.get("payment-required") ?? "", "base64").toString()).accepts[0];
  say(`   GET /api/grants/…/x402 → ${C.yellow}HTTP ${unpaid.status}${C.reset}: pay ${usdc(BigInt(a.amount))} to the grant's own escrow ${a.payTo.slice(0, 8)}…`);
  const sponsorFetch = wrapFetchWithPaymentFromConfig(route, {
    schemes: [{ network: NETWORK, client: new ExactSvmScheme(toClientSvmSigner(await createKeyPairSignerFromBytes(sponsorKp.secretKey)), { rpcUrl: RPC }) }],
    spendControls: { allowedAssets: [{ network: NETWORK, asset: mint.toBase58(), maxAmountPerPayment: toBaseUnits(100).toString() }] },
  });
  const paid = await sponsorFetch(url);
  const tx = decodePaymentResponseHeader(paid.headers.get("payment-response") ?? "").transaction;
  await Promise.all(pending.splice(0));
  const g = (await funder.fetchGrant(oc.grant))!;
  say(`   ${C.green}HTTP ${paid.status}${C.reset} · paid by a sponsor with ${(await connection.getBalance(sponsorKp.publicKey)) / LAMPORTS_PER_SOL} SOL · grant is now ${C.bold}${g.status}${C.reset}, split locked`);
  if (!LOCAL) say(`   ${C.dim}${explorer("tx", tx)}${C.reset}`);

  head("6 · Work approved: everyone paid to their own wallet");
  const m0 = funder.milestonePda(oc.grant, 0);
  await alpha.send([await alpha.submitMilestoneIx(oc.grant, m0, "https://github.com/alpha-labs/turbo-indexer/releases/tag/v1", "v1 shipped", new Uint8Array(32))]);
  const [sig] = (await funder.approveAndRelease(oc.grant, m0, "Great work")).slice(-1);
  say(`   Indexer v1 approved → Alpha team ${C.bold}${usdc(await balance(alphaKp.publicKey))}${C.reset} · borsh-lite ${C.bold}${usdc(await balance(libKp.publicKey))}${C.reset}`);
  if (!LOCAL) say(`   ${C.dim}${explorer("tx", sig)}${C.reset}`);
  say(`   ${C.dim}open the grant in the app: ${APP}/grants/${oc.grant.toBase58()}${C.reset}`);
  const ok = (await balance(alphaKp.publicKey)) === toBaseUnits(24) && (await balance(libKp.publicKey)) === toBaseUnits(6);
  say(ok ? `\n   ${C.green}✔ open call → applications → selection → x402 funding → everyone paid${C.reset}` : "\n   ✖ unexpected balances");
  if (!ok) process.exit(1);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
