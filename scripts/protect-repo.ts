/**
 * Protects a real GitHub repository with PatchBond on the live network.
 *
 *   RPC_URL=https://api.devnet.solana.com REPO=owner/name MINT=<usdc mint> CHECKER=<checker pubkey> yarn ts-node scripts/protect-repo.ts
 *
 * The CLI wallet (~/.config/solana/id.json) becomes the maintainer: it registers
 * the project and creates the bond policy. CHECKER is the key the app's server
 * holds (PATCHBOND_CHECKER_SECRET_KEY); it can refund but never forfeit.
 */
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { UnicornMeshClient, toBaseUnits } from "@unicornmesh/sdk";
import { readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

async function main() {
  const rpc = process.env.RPC_URL ?? "https://api.devnet.solana.com";
  const repo = process.env.REPO!;
  const mint = new PublicKey(process.env.MINT!);
  const checker = new PublicKey(process.env.CHECKER!);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("REPO must be owner/name");

  const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(join(homedir(), ".config/solana/id.json"), "utf8"))));
  const client = new UnicornMeshClient(new AnchorProvider(new Connection(rpc, "confirmed"), new Wallet(payer), { commitment: "confirmed" }));
  const repoUrl = `https://github.com/${repo}`;

  const projects = await client.fetchProjects();
  if (!projects.some((p) => p.owner.equals(payer.publicKey) && p.repoUrl === repoUrl)) {
    await client.send([await client.registerProjectIx({ name: repo, repoUrl, license: "MIT", description: "Protected by PatchBond", fundingGoal: 0n })]);
    console.log("registered project", repoUrl);
  }
  const { ix, policy } = await client.createBondPolicyIx({
    mint,
    checker,
    forfeitRecipient: payer.publicKey,
    pricing: { baseAmount: toBaseUnits("0.5"), maxAmount: toBaseUnits(20), repoSurgeBps: 2500, personalSurgeBps: 5000, forfeitPenaltyBps: 10000, reputationDiscountBps: 1000, maxDiscountBps: 5000 },
  });
  await client.send([ix]);
  console.log("bond policy", policy.toBase58(), "· maintainer", payer.publicKey.toBase58(), "· checker", checker.toBase58());
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
