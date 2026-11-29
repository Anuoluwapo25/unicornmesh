"use client";

import Link from "next/link";
import { ArrowRight, ArrowUpRight, Ban, GitPullRequest, Lock, ShieldCheck, Undo2 } from "lucide-react";
import { fromBaseUnits } from "@unicornmesh/sdk";
import { usePatchBond } from "@/lib/data";
import { ReportSearch } from "@/components/report-search";
import { short, timeAgo } from "@/lib/format";
import { Badge, Button, Card, CardHeader, Empty, PageHeader, Skeleton, Stat, type Tone } from "@/components/ui";

const VERDICT: Record<string, { tone: Tone; label: string }> = {
  none: { tone: "neutral", label: "Checking" },
  pass: { tone: "accent", label: "Pass" },
  slop: { tone: "danger", label: "Slop" },
  unsure: { tone: "warn", label: "Unsure" },
};
const STATUS: Record<string, { tone: Tone; label: string }> = {
  open: { tone: "sky", label: "Held" },
  refunded: { tone: "accent", label: "Refunded" },
  forfeited: { tone: "danger", label: "Forfeited" },
};
const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);
const usdc = (v: bigint) => fromBaseUnits(v);

export default function PatchBondPage() {
  const { data, isLoading, error } = usePatchBond();
  const policies = data?.policies ?? [];
  const bonds = data?.bonds ?? [];
  const held = sum(policies.map((p) => p.openAmount));
  const refunded = sum(policies.map((p) => p.totalRefunded));
  const forfeited = sum(policies.map((p) => p.totalForfeited));
  const refundedCount = policies.reduce((a, p) => a + p.refundedCount, 0);
  const forfeitedCount = policies.reduce((a, p) => a + p.forfeitedCount, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="PatchBond"
        title={<>Bonds on pull requests.</>}
        body="Every bond, verdict and refund on PatchBond, read live from Solana. Real work gets every cent back; slop pays the project."
        actions={
          <Button href="/#patchbond" variant="outline">
            How it works <ArrowRight className="size-4" />
          </Button>
        }
      />

      {error && <Card className="border-danger/30 p-4 text-sm text-danger">Could not read bonds from the RPC endpoint. Check NEXT_PUBLIC_RPC_URL and NEXT_PUBLIC_PROGRAM_ID.</Card>}

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {isLoading ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[112px] rounded-2xl" />)
        ) : (
          <>
            <Stat label="Protected repositories" value={policies.length} sub={`${policies.filter((p) => p.active).length} accepting bonds`} icon={<ShieldCheck className="size-4" />} />
            <Stat label="Held right now" value={usdc(held)} sub={`USDC across ${bonds.filter((b) => b.status === "open").length} open bonds`} icon={<Lock className="size-4" />} />
            <Stat accent label="Refunded" value={<span className="text-mint">{usdc(refunded)}</span>} sub={`USDC to ${refundedCount} real contributions`} icon={<Undo2 className="size-4" />} />
            <Stat label="Forfeited" value={<span className={forfeitedCount ? "text-danger" : undefined}>{usdc(forfeited)}</span>} sub={`USDC from ${forfeitedCount} slop PRs`} icon={<Ban className="size-4" />} />
          </>
        )}
      </section>

      <Card>
        <CardHeader title="Recent bonds" hint="Open one to see its findings and verify the signed verdict yourself" />
        {isLoading ? (
          <div className="space-y-3 p-5">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
        ) : !bonds.length ? (
          <Empty
            icon={<GitPullRequest className="size-5" />}
            title="No bonds yet"
            body="When a stranger opens a pull request on a protected repository and posts a bond, it appears here with its verdict."
            action={
              <Button href="/#patchbond" variant="outline">
                See how it works
              </Button>
            }
          />
        ) : (
          <ul className="divide-y divide-line">
            {bonds.slice(0, 50).map((b) => (
              <li key={b.address.toBase58()}>
                <Link href={`/bond/${b.repo}/${b.prNumber}`} className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-fg/[0.03]">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-elev-2 text-fg-2 ring-1 ring-line">
                    <GitPullRequest className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-medium text-fg">
                      {b.repo} <span className="font-normal text-fg-3">#{b.prNumber}</span>
                    </div>
                    <div className="mt-0.5 truncate text-[12.5px] text-fg-3">
                      by {short(b.contributor)} · opened {timeAgo(b.openedAt)}
                      {b.decisionNote ? ` · “${b.decisionNote}”` : ""}
                    </div>
                  </div>
                  <div className="hidden gap-1.5 sm:flex">
                    <Badge tone={VERDICT[b.verdict].tone}>{VERDICT[b.verdict].label}</Badge>
                    <Badge tone={STATUS[b.status].tone} dot>
                      {STATUS[b.status].label}
                    </Badge>
                  </div>
                  <div className="tabular w-24 text-right text-[14px] font-semibold text-fg">{usdc(b.amount)} USDC</div>
                  <ArrowUpRight className="size-4 shrink-0 text-fg-3" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ReportSearch bonds={data?.bonds} />

      {policies.length > 0 && (
        <Card>
          <CardHeader title="Protected repositories" hint="Each has its own bond policy, set by its maintainer" />
          <ul className="divide-y divide-line">
            {policies.map((p) => (
              <li key={p.address.toBase58()} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 py-4 text-[13.5px]">
                <span className="min-w-0 flex-1 truncate font-medium text-fg">{p.repo}</span>
                <span className="text-fg-3">
                  Base bond <span className="tabular font-medium text-fg">{usdc(p.pricing.baseAmount)} USDC</span>
                </span>
                <span className="text-fg-3">
                  Decided within <span className="font-medium text-fg">{Math.round(p.decisionWindowSecs / 86400) || "<1"} days</span>
                </span>
                <Badge tone={p.active ? "accent" : "neutral"} dot>
                  {p.active ? "Accepting bonds" : "Paused"}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
