import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";

/**
 * Devnet test-USDC faucet. The mint authority key lives only in the server
 * environment (FAUCET_SECRET_KEY) and is never sent to the browser.
 * This faucet mints a UnicornMesh *test* token, not Circle USDC.
 */
const AMOUNT = 1_000n * 1_000_000n;
const COOLDOWN_MS = 60_000;
const recent = new Map<string, number>();

export async function POST(req: Request) {
  const secret = process.env.FAUCET_SECRET_KEY;
  const mintStr = process.env.NEXT_PUBLIC_USDC_MINT;
  const cluster = process.env.NEXT_PUBLIC_SOLANA_CLUSTER ?? "devnet";
  if (!secret || !mintStr) return Response.json({ error: "Faucet is not configured on this deployment." }, { status: 503 });
  if (cluster === "mainnet-beta") return Response.json({ error: "Faucet is disabled on mainnet." }, { status: 403 });

  let wallet: PublicKey;
  try {
    const body = await req.json();
    wallet = new PublicKey(body.wallet);
  } catch {
    return Response.json({ error: "Invalid wallet address." }, { status: 400 });
  }
  const last = recent.get(wallet.toBase58()) ?? 0;
  if (Date.now() - last < COOLDOWN_MS) return Response.json({ error: "Please wait a minute between requests." }, { status: 429 });

  try {
    const authority = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(secret)));
    const mint = new PublicKey(mintStr);
    const connection = new Connection(process.env.NEXT_PUBLIC_RPC_URL ?? "https://api.devnet.solana.com", "confirmed");
    const ata = getAssociatedTokenAddressSync(mint, wallet, true);
    const tx = new Transaction().add(
      createAssociatedTokenAccountIdempotentInstruction(authority.publicKey, ata, wallet, mint),
      createMintToCheckedInstruction(mint, ata, authority.publicKey, AMOUNT, 6),
    );
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
    tx.recentBlockhash = blockhash;
    tx.feePayer = authority.publicKey;
    tx.sign(authority);
    const signature = await connection.sendRawTransaction(tx.serialize());
    await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
    recent.set(wallet.toBase58(), Date.now());
    return Response.json({ signature, amount: "1000" });
  } catch (e) {
    console.error("faucet", e);
    return Response.json({ error: "Faucet transaction failed. The faucet may be out of SOL." }, { status: 500 });
  }
}
