import { PublicKey } from "@solana/web3.js";
import { DEFAULT_PROGRAM_ID } from "@unicornmesh/sdk";

export const CLUSTER = (process.env.NEXT_PUBLIC_SOLANA_CLUSTER ?? "devnet") as "devnet" | "localnet" | "mainnet-beta";
export const RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL ?? (CLUSTER === "localnet" ? "http://127.0.0.1:8899" : "https://api.devnet.solana.com");
export const PROGRAM_ID = process.env.NEXT_PUBLIC_PROGRAM_ID
  ? new PublicKey(process.env.NEXT_PUBLIC_PROGRAM_ID)
  : DEFAULT_PROGRAM_ID;
export const USDC_MINT = process.env.NEXT_PUBLIC_USDC_MINT ? new PublicKey(process.env.NEXT_PUBLIC_USDC_MINT) : null;

export function explorerUrl(kind: "tx" | "address", value: string) {
  const base = `https://explorer.solana.com/${kind}/${value}`;
  if (CLUSTER === "mainnet-beta") return base;
  if (CLUSTER === "localnet") return `${base}?cluster=custom&customUrl=${encodeURIComponent(RPC_URL)}`;
  return `${base}?cluster=${CLUSTER}`;
}
