"use client";

import { splitAmount, type RecipientView } from "@unicornmesh/sdk";
import { colorFor, pct, repoName, short, usd } from "@/lib/format";
import { cx } from "./ui";

type R = Pick<RecipientView, "wallet" | "bps" | "role" | "label" | "repoUrl">;

const ROLE_LABEL = { project: "Project", dependency: "Dependency", contributor: "Contributor" } as const;

/**
 * Sankey-style diagram of one milestone payout: the escrowed amount on the
 * left, a band per recipient whose thickness is its basis-point share.
 */
export function FlowGraph({
  amount,
  recipients,
  sourceLabel = "Milestone escrow",
  sourceSub,
  state = "committed",
  compact = false,
}: {
  amount: bigint;
  recipients: R[];
  sourceLabel?: string;
  sourceSub?: string;
  state?: "committed" | "paid" | "preview" | "void";
  /** Narrow layout for sidebars (~360px). */
  compact?: boolean;
}) {
  const n = Math.max(1, recipients.length);
  const W = compact ? 400 : 700;
  const cardH = compact ? 52 : 62;
  const gap = compact ? 8 : 12;
  const H = Math.max(compact ? 150 : 200, n * cardH + (n - 1) * gap);
  const srcW = compact ? 116 : 188;
  const srcH = Math.min(H, Math.max(compact ? 100 : 120, H * 0.62));
  const srcY = (H - srcH) / 2;
  const tx = compact ? 196 : 400;
  const maxLabel = compact ? 13 : 22;
  const bandMax = srcH - 24;
  const shares = amount > 0n ? splitAmount(amount, recipients) : recipients.map(() => 0n);

  let acc = srcY + 12;
  const bands = recipients.map((r, i) => {
    const t = Math.max(2, (r.bps / 10_000) * bandMax);
    const s0 = acc;
    acc += t;
    const cy = i * (cardH + gap) + cardH / 2;
    return { r, i, s0, s1: s0 + t, t0: cy - t / 2, t1: cy + t / 2, cy, share: shares[i] };
  });
  const mx = (srcW + tx) / 2;
  const animated = state === "committed" || state === "preview";

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto h-auto w-full" style={{ maxWidth: W }} role="img" aria-label="Milestone distribution flow">
        <defs>
          {bands.map((b) => (
            <linearGradient key={b.i} id={`band-${b.i}`} x1="0" x2="1">
              <stop offset="0" stopColor={colorFor(b.i)} stopOpacity={state === "void" ? 0.05 : 0.22} />
              <stop offset="1" stopColor={colorFor(b.i)} stopOpacity={state === "void" ? 0.08 : 0.38} />
            </linearGradient>
          ))}
          <linearGradient id="src-g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#2a2838" />
            <stop offset="1" stopColor="#14131c" />
          </linearGradient>
        </defs>

        {/* Bands */}
        {bands.map((b) => (
          <g key={b.i}>
            <path
              d={`M${srcW},${b.s0} C${mx},${b.s0} ${mx},${b.t0} ${tx},${b.t0} L${tx},${b.t1} C${mx},${b.t1} ${mx},${b.s1} ${srcW},${b.s1} Z`}
              fill={`url(#band-${b.i})`}
            />
            <path
              d={`M${srcW},${(b.s0 + b.s1) / 2} C${mx},${(b.s0 + b.s1) / 2} ${mx},${b.cy} ${tx},${b.cy}`}
              fill="none"
              stroke={colorFor(b.i)}
              strokeOpacity={state === "void" ? 0.15 : 0.9}
              strokeWidth={1.25}
              strokeDasharray={animated ? "3 9" : undefined}
              className={animated ? "animate-flow" : undefined}
            />
          </g>
        ))}

        {/* Source node */}
        <rect x={0.5} y={srcY} width={srcW} height={srcH} rx={18} fill="url(#src-g)" style={{ stroke: "var(--color-line-2)" }} />
        <text x={compact ? 12 : 20} y={srcY + (compact ? 22 : 30)} fill="rgba(255,255,255,.55)" fontSize={compact ? 9.5 : 11} fontWeight={500} letterSpacing=".06em">
          {sourceLabel.toUpperCase()}
        </text>
        <text x={compact ? 12 : 20} y={srcY + srcH / 2 + 8} fill="#ffffff" fontSize={compact ? 20 : 30} fontWeight={600} style={{ fontVariantNumeric: "tabular-nums" }}>
          {usd(amount)}
        </text>
        <text x={compact ? 12 : 20} y={srcY + srcH / 2 + (compact ? 24 : 28)} fill="rgba(255,255,255,.55)" fontSize={compact ? 10 : 12}>
          USDC
        </text>
        {sourceSub && !compact && (
          <text x={20} y={srcY + srcH - 18} fill="#3ee8a5" fontSize="11.5" fontWeight={500}>
            {sourceSub}
          </text>
        )}

        {/* Recipient nodes */}
        {bands.map((b) => {
          const y = b.i * (cardH + gap);
          return (
            <g key={b.i} transform={`translate(${tx},${y})`}>
              <rect x={0.5} y={0.5} width={W - tx - 1} height={cardH - 1} rx={16} style={{ fill: "var(--color-elev)", stroke: "var(--color-line-2)" }} />
              <rect x={0} y={12} width={3} height={cardH - 24} rx={1.5} fill={colorFor(b.i)} />
              <text x={compact ? 12 : 18} y={compact ? 22 : 26} style={{ fill: "var(--color-fg)" }} fontSize={compact ? 12 : 13.5} fontWeight={500}>
                {b.r.label.length > maxLabel ? b.r.label.slice(0, maxLabel - 1) + "…" : b.r.label}
              </text>
              <text x={compact ? 12 : 18} y={compact ? 39 : 45} style={{ fill: "var(--color-fg-3)" }} fontSize={compact ? 10 : 11} fontFamily="var(--font-geist-mono)">
                {compact ? ROLE_LABEL[b.r.role] : `${ROLE_LABEL[b.r.role]} · ${short(b.r.wallet)}`}
              </text>
              <text x={W - tx - 12} y={compact ? 22 : 26} textAnchor="end" fill={colorFor(b.i)} fontSize={compact ? 12.5 : 14} fontWeight={600} style={{ fontVariantNumeric: "tabular-nums" }}>
                {usd(b.share)}
              </text>
              <text x={W - tx - 12} y={compact ? 39 : 45} textAnchor="end" fontSize={compact ? 10 : 11} style={{ fill: "var(--color-fg-3)", fontVariantNumeric: "tabular-nums" }}>
                {pct(b.r.bps)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Compact split: stacked bar plus a row per recipient. Works at any width. */
export function SplitList({ amount, recipients, compact, paid }: { amount: bigint; recipients: R[]; compact?: boolean; paid?: boolean }) {
  const shares = amount > 0n ? splitAmount(amount, recipients) : recipients.map(() => 0n);
  return (
    <div>
      <div className="flex h-2 w-full gap-1 overflow-hidden">
        {recipients.map((r, i) => (
          <div key={i} className="h-full rounded-full" style={{ width: `${r.bps / 100}%`, background: colorFor(i) }} />
        ))}
      </div>
      <div className={cx("mt-4", compact ? "space-y-2" : "divide-y divide-line")}>
        {recipients.map((r, i) => (
          <div key={i} className={cx("flex items-center gap-3", compact ? "text-[13px]" : "py-3 text-[15px]")}>
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: colorFor(i) }} />
            <span className="min-w-0 flex-1 truncate">
              <span className="font-medium text-fg">{r.label}</span>
              {!compact && (
                <span className="ml-2 text-[13px] text-fg-3">
                  {ROLE_LABEL[r.role]}
                  {r.repoUrl ? ` · ${repoName(r.repoUrl)}` : ""}
                </span>
              )}
            </span>
            <span className="tabular w-12 text-right text-[13px] text-fg-3">{pct(r.bps)}</span>
            <span className={cx("tabular w-24 text-right font-semibold", paid ? "text-accent-fg" : "text-fg")}>{usd(shares[i])}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
