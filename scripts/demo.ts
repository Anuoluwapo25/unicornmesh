/**
 * End-to-end UnicornMesh demo with real SPL token transfers.
 *
 *   1. Registers three open-source project profiles (project + 2 dependencies)
 *   2. Funder creates a 1,000 USDC grant with two milestones (400 + 600)
 *      Milestone 1 split: project 60% · dependency A 25% · dependency B 15%
 *   3. Project submits evidence for milestone 1
 *   4. Funder approves → program pays 240 / 100 / 60 USDC atomically
 *   5. Reads balances back from chain and asserts them
 *
 * Funder = your Solana CLI wallet. It must hold test USDC (mint from
 * app/.env.local) or be the mint's authority. Generated recipient keys are
 * saved to .keys/demo-*.json so you can import them into a wallet.
 *
 *   RPC_URL=https://api.devnet.solana.com yarn demo
 */
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { getAccount, getAssociatedTokenAddressSync, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createHash } from "crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { UnicornMeshClient, fromBaseUnits, toBaseUnits } from "../sdk/src";

const RPC = process.env.RPC_URL ?? "https://api.devnet.solana.com";
const cluster = RPC.includes("127.0.0.1") || RPC.includes("localhost") ? `custom&customUrl=${encodeURIComponent(RPC)}` : "devnet";
const tx = (s: string) => `https://explorer.solana.com/tx/${s}?cluster=${cluster}`;
const load = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));
const env = Object.fromEntries(
  (existsSync("app/.env.local") ? readFileSync("app/.env.local", "utf8") : "")
    .split("\n")
    .filter((l) => l.includes("="))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);

function key(name: string) {
  mkdirSync(".keys", { recursive: true });
  const p = `.keys/demo-${name}.json`;
  if (!existsSync(p)) writeFileSync(p, JSON.stringify(Array.from(Keypair.generate().secretKey)));
  return load(p);
}

async function main() {
  const connection = new Connection(RPC, "confirmed");
  const payer = load(process.env.ANCHOR_WALLET ?? join(homedir(), ".config/solana/id.json"));
  const mint = new PublicKey(process.env.USDC_MINT ?? env.NEXT_PUBLIC_USDC_MINT);
  const programId = new PublicKey(process.env.PROGRAM_ID ?? env.NEXT_PUBLIC_PROGRAM_ID);
  const client = (kp: Keypair) => new UnicornMeshClient(new AnchorProvider(connection, new Wallet(kp), { commitment: "confirmed" }), programId);

  const funder = client(payer);
  const projectKp = key("project");
  const depA = key("dependency-a");
  const depB = key("dependency-b");
  console.log(`\nFunder        ${payer.publicKey.toBase58()}`);
  console.log(`Project       ${projectKp.publicKey.toBase58()}`);
  console.log(`Dependency A  ${depA.publicKey.toBase58()}`);
  console.log(`Dependency B  ${depB.publicKey.toBase58()}\n`);

  // Fund recipients with a little SOL for profile rent and fees.
  for (const kp of [projectKp, depA, depB]) {
    if ((await connection.getBalance(kp.publicKey)) < 0.02 * LAMPORTS_PER_SOL) {
      await sendAndConfirmTransaction(
        connection,
        new Transaction().add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: kp.publicKey, lamports: 0.05 * LAMPORTS_PER_SOL })),
        [payer],
      );
    }
  }

  // Ensure funder holds 1,000 test USDC (mints via faucet authority if available).
  const funderAta = await getOrCreateAssociatedTokenAccount(connection, payer, mint, payer.publicKey, false, "confirmed");
  if (funderAta.amount < toBaseUnits(1000) && env.FAUCET_SECRET_KEY) {
    const faucet = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(env.FAUCET_SECRET_KEY)));
    await mintTo(connection, payer, mint, funderAta.address, faucet, toBaseUnits(1000), [], { commitment: "confirmed" });
  }

  // 1. Project profiles
  const profiles: [Keypair, string, string, string][] = [
    [projectKp, "solana-indexer", "https://github.com/unicornmesh-demo/solana-indexer", "Open-source account indexer for Solana programs."],
    [depA, "borsh-lite", "https://github.com/unicornmesh-demo/borsh-lite", "Tiny Borsh serialisation library used by the indexer."],
    [depB, "rpc-pool", "https://github.com/unicornmesh-demo/rpc-pool", "RPC connection pooling and retry layer."],
  ];
  for (const [kp, name, repoUrl, description] of profiles) {
    const c = client(kp);
    if (!(await c.fetchProject(kp.publicKey))) {
      await c.send([await c.registerProjectIx({ name, repoUrl, license: "Apache-2.0", description, fundingGoal: toBaseUnits(5000) })]);
      console.log(`✓ Registered project profile: ${name}`);
    }
  }

  const before = { p: await bal(connection, mint, projectKp.publicKey), a: await bal(connection, mint, depA.publicKey), b: await bal(connection, mint, depB.publicKey) };

  // 2. Grant: 1,000 USDC, two milestones, committed split, funded in one wallet approval
  const recipients = [
    { wallet: projectKp.publicKey, bps: 6000, role: "project" as const, label: "solana-indexer", repoUrl: profiles[0][2] },
    { wallet: depA.publicKey, bps: 2500, role: "dependency" as const, label: "borsh-lite", repoUrl: profiles[1][2] },
    { wallet: depB.publicKey, bps: 1500, role: "dependency" as const, label: "rpc-pool", repoUrl: profiles[2][2] },
  ];
  const { grant, signatures } = await funder.createFundedGrant({
    name: "Solana indexer: Q1 milestone grant",
    description: "Funds two releases of an open-source Solana indexer and the upstream libraries it relies on.",
    repoUrl: profiles[0][2],
    project: projectKp.publicKey,
    mint,
    deposit: toBaseUnits(1000),
    milestones: [
      { title: "Indexer v1", description: "Ship the account indexer with a public query API.", amount: toBaseUnits(400), recipients },
      { title: "Docs and TypeScript SDK", description: "Publish documentation and a TS SDK.", amount: toBaseUnits(600), recipients },
    ],
  });
  console.log(`✓ Grant created and funded: ${grant.toBase58()}`);
  signatures.forEach((s) => console.log(`  ${tx(s)}`));
  const vault = funder.vaultPda(grant);
  console.log(`  Vault balance: ${fromBaseUnits((await getAccount(connection, vault)).amount)} USDC`);

  // 3. Project submits evidence
  const project = client(projectKp);
  const m0 = funder.milestonePda(grant, 0);
  const links = "https://github.com/unicornmesh-demo/solana-indexer/pull/42";
  const note = "Indexer v1 shipped with public query API and tests.";
  const hash = createHash("sha256").update(JSON.stringify({ links: [links], note })).digest();
  const [sub] = await project.send([await project.submitMilestoneIx(grant, m0, links, note, hash)]);
  console.log(`✓ Milestone 1 submitted by project\n  ${tx(sub)}`);

  // 4. Funder approves → atomic distribution
  const [rel] = await funder.approveAndRelease(grant, m0, "Verified PR #42");
  console.log(`✓ Milestone 1 approved and distributed (single transaction)\n  ${tx(rel)}`);

  // 5. Verify balances on-chain
  const after = { p: await bal(connection, mint, projectKp.publicKey), a: await bal(connection, mint, depA.publicKey), b: await bal(connection, mint, depB.publicKey) };
  const delta = { p: after.p - before.p, a: after.a - before.a, b: after.b - before.b };
  const vaultAfter = (await getAccount(connection, vault)).amount;
  console.log("\nOn-chain balance changes:");
  console.log(`  Project       +${fromBaseUnits(delta.p)} USDC`);
  console.log(`  Dependency A  +${fromBaseUnits(delta.a)} USDC`);
  console.log(`  Dependency B  +${fromBaseUnits(delta.b)} USDC`);
  console.log(`  Vault remaining ${fromBaseUnits(vaultAfter)} USDC (for milestone 2)`);
  const ok = delta.p === toBaseUnits(240) && delta.a === toBaseUnits(100) && delta.b === toBaseUnits(60) && vaultAfter === toBaseUnits(600);
  console.log(ok ? "\n✅ Verified: 240 / 100 / 60 USDC distributed, 600 USDC remains escrowed.\n" : "\n❌ Balance check FAILED\n");
  if (!ok) process.exit(1);
}

async function bal(connection: Connection, mint: PublicKey, owner: PublicKey) {
  try {
    return (await getAccount(connection, getAssociatedTokenAddressSync(mint, owner))).amount;
  } catch {
    return 0n;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
