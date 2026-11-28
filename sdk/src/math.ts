import BN from "bn.js";

export const BPS_DENOMINATOR = 10_000;
export const USDC_DECIMALS = 6;

export type Role = "project" | "dependency" | "contributor";

/** Mirrors the on-chain split exactly: floor per recipient, dust to the first Project recipient. */
export function splitAmount(amount: bigint, recipients: { bps: number; role: Role }[]): bigint[] {
  const shares = recipients.map((r) => (amount * BigInt(r.bps)) / BigInt(BPS_DENOMINATOR));
  const dust = amount - shares.reduce((a, b) => a + b, 0n);
  if (dust > 0n) {
    const idx = Math.max(0, recipients.findIndex((r) => r.role === "project"));
    shares[idx] += dust;
  }
  return shares;
}

/** "400" or "400.5" → base units, without floating point. */
export function toBaseUnits(value: string | number, decimals = USDC_DECIMALS): bigint {
  const s = String(value).trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`Invalid amount: ${value}`);
  const [whole, frac = ""] = s.split(".");
  if (frac.length > decimals) throw new Error(`Too many decimal places: ${value}`);
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, "0") || "0");
}

export function fromBaseUnits(value: bigint | BN | number, decimals = USDC_DECIMALS): string {
  const v = BigInt(value.toString());
  const base = 10n ** BigInt(decimals);
  const whole = v / base;
  const frac = (v % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

export function formatUsdc(value: bigint | BN | number, opts: { compact?: boolean } = {}): string {
  const n = Number(fromBaseUnits(value));
  return n.toLocaleString("en-US", {
    maximumFractionDigits: opts.compact ? 1 : 2,
    notation: opts.compact && n >= 10_000 ? "compact" : "standard",
  });
}

export const percentToBps = (pct: string | number): number => {
  const s = String(pct);
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error(`Invalid percentage: ${pct}`);
  const [w, f = ""] = s.split(".");
  return Number(w) * 100 + Number(f.padEnd(2, "0"));
};

export const bpsToPercent = (bps: number) => (bps / 100).toFixed(bps % 100 === 0 ? 0 : 2);

// ───────────── PatchBond ─────────────

export interface BondPricingInput {
  baseAmount: bigint;
  maxAmount: bigint;
  repoSurgeBps: number;
  personalSurgeBps: number;
  forfeitPenaltyBps: number;
  reputationDiscountBps: number;
  maxDiscountBps: number;
}

/**
 * Mirrors `BondPricing::quote` on-chain exactly:
 * base × (1 − discount) × (1 + repo surge) × (1 + personal surge + penalty), clamped to [1, max].
 */
export function quoteBond(
  p: BondPricingInput,
  repoOpenBonds: number,
  c: { openBonds: number; refunded: number; forfeited: number } = { openBonds: 0, refunded: 0, forfeited: 0 },
): bigint {
  const BPS = BigInt(BPS_DENOMINATOR);
  const min = (a: bigint, b: bigint) => (a < b ? a : b);
  const discount = min(BigInt(c.refunded) * BigInt(p.reputationDiscountBps), BigInt(p.maxDiscountBps));
  const repo = BPS + BigInt(repoOpenBonds) * BigInt(p.repoSurgeBps);
  const personal = BPS + BigInt(c.openBonds) * BigInt(p.personalSurgeBps) + BigInt(c.forfeited) * BigInt(p.forfeitPenaltyBps);
  let v = (p.baseAmount * (BPS - discount)) / BPS;
  v = min((v * repo) / BPS, p.maxAmount);
  v = min((v * personal) / BPS, p.maxAmount);
  return v < 1n ? 1n : v;
}
