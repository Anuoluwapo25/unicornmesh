import type { PublicKey } from "@solana/web3.js";
import { formatUsdc } from "@grantmesh/sdk";

export const short = (k: PublicKey | string, n = 4) => {
  const s = typeof k === "string" ? k : k.toBase58();
  return `${s.slice(0, n)}…${s.slice(-n)}`;
};

export const usd = (v: bigint, compact = false) => formatUsdc(v, { compact });

export function timeAgo(unix: number) {
  if (!unix) return "—";
  const s = Math.max(0, Date.now() / 1000 - unix);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(unix * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export const pct = (bps: number) => `${(bps / 100).toFixed(bps % 100 ? 2 : 0)}%`;

export function repoName(url: string) {
  const m = url.match(/github\.com\/([^/]+\/[^/#?]+)/i);
  return m ? m[1] : url.replace(/^https?:\/\//, "");
}

/** Recipient colour palette: index 0 is always the funded project. */
export const RECIPIENT_COLORS = ["#3ee8a5", "#9d8cff", "#5cb8ff", "#ffb547", "#ff7ab6", "#7ee0ff", "#c4f25c", "#ff8f6b"];
export const colorFor = (i: number) => RECIPIENT_COLORS[i % RECIPIENT_COLORS.length];
