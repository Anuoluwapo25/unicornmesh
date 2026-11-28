/**
 * Creates a 6-decimal "test USDC" mint for devnet/localnet demos.
 * The mint authority is a separate faucet keypair stored in .keys/ (gitignored),
 * used only by the server-side /api/faucet route. Writes app/.env.local.
 *
 *   RPC_URL=https://api.devnet.solana.com yarn ts-node scripts/create-test-usdc.ts
 */
import { createMint } from "@solana/spl-token";
import { Connection, Keypair, LAMPORTS_PER_SOL, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

const RPC = process.env.RPC_URL ?? "https://api.devnet.solana.com";
const CLUSTER = process.env.CLUSTER ?? (RPC.includes("127.0.0.1") || RPC.includes("localhost") ? "localnet" : "devnet");
const WALLET = process.env.ANCHOR_WALLET ?? join(homedir(), ".config/solana/id.json");
const PROGRAM_ID = process.env.PROGRAM_ID ?? JSON.parse(readFileSync("sdk/src/idl/unicornmesh.json", "utf8")).address;

const load = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));

async function main() {
  const connection = new Connection(RPC, "confirmed");
  const payer = load(WALLET);
  mkdirSync(".keys", { recursive: true });
  const faucetPath = `.keys/faucet-${CLUSTER}.json`;
  if (!existsSync(faucetPath)) writeFileSync(faucetPath, JSON.stringify(Array.from(Keypair.generate().secretKey)));
  const faucet = load(faucetPath);

  const bal = await connection.getBalance(faucet.publicKey);
  if (bal < 0.2 * LAMPORTS_PER_SOL) {
    await sendAndConfirmTransaction(
      connection,
      new Transaction().add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: faucet.publicKey, lamports: 0.5 * LAMPORTS_PER_SOL })),
      [payer],
    );
  }
  const mint = await createMint(connection, payer, faucet.publicKey, null, 6, undefined, { commitment: "confirmed" });
  console.log("Test USDC mint:", mint.toBase58());
  console.log("Faucet authority:", faucet.publicKey.toBase58());

  const env = [
    `NEXT_PUBLIC_SOLANA_CLUSTER=${CLUSTER}`,
    `NEXT_PUBLIC_RPC_URL=${RPC}`,
    `NEXT_PUBLIC_PROGRAM_ID=${PROGRAM_ID}`,
    `NEXT_PUBLIC_USDC_MINT=${mint.toBase58()}`,
    `FAUCET_SECRET_KEY=${JSON.stringify(Array.from(faucet.secretKey))}`,
    "",
  ].join("\n");
  writeFileSync("app/.env.local", env);
  console.log("Wrote app/.env.local");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
