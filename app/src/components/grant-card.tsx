"use client";

import Link from "next/link";
import { ArrowUpRight, GitBranch, Layers } from "lucide-react";
import type { GrantView } from "@unicornmesh/sdk";
import type { Protocol } from "@/lib/data";
import { colorFor, repoName, timeAgo, usd } from "@/lib/format";
import { GrantStatusBadge } from "./status";
import { isOpenCall } from "@unicornmesh/sdk";
import { Badge, Card, ProgressBar } from "./ui";

export function GrantCard({ grant, protocol }: { grant: GrantView; protocol: Protocol }) {
  const dists = protocol.distributions.filter((d) => d.grant.equals(grant.address));
  const deps = new Set(dists.flatMap((d) => d.recipients.filter((r) => r.role !== "project").map((r) => r.wallet.toBase58())));
  const recipients = dists[0]?.recipients ?? [];
  const outstanding = grant.totalAllocated - grant.totalReleased - grant.totalForfeited;
  return (
    <Link href={`/grants/${grant.address.toBase58()}`} className="group block">
      <Card className="h-full p-5 transition duration-200 group-hover:-translate-y-0.5 group-hover:ring-1 group-hover:ring-line-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-[15px] font-medium tracking-tight">{grant.name}</h3>
              <ArrowUpRight className="size-3.5 shrink-0 text-fg-3 opacity-0 transition group-hover:opacity-100" />
            </div>
            {grant.repoUrl && (
              <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-fg-3">
                <GitBranch className="size-3" />
                {repoName(grant.repoUrl)}
              </div>
            )}
          </div>
          {isOpenCall(grant) ? <Badge tone="warn" dot>Open call</Badge> : <GrantStatusBadge status={grant.status} />}
        </div>
        <p className="mt-3 line-clamp-2 min-h-[2.6em] text-[13px] leading-relaxed text-fg-2">{grant.description || "No description."}</p>

        <div className="mt-5 flex items-end justify-between">
          <div>
            <div className="text-[11px] text-fg-3">Distributed</div>
            <div className="tabular mt-1 text-lg font-semibold">
              {usd(grant.totalReleased)} <span className="text-xs font-normal text-fg-3">/ {usd(grant.totalAllocated)}</span>
            </div>
          </div>
          <div className="flex -space-x-1.5">
            {recipients.slice(0, 5).map((r, i) => (
              <span key={i} title={r.label} className="size-5 rounded-full ring-2 ring-elev" style={{ background: colorFor(i) }} />
            ))}
          </div>
        </div>
        <ProgressBar
          className="mt-3"
          segments={[
            { value: Number(grant.totalReleased), color: "var(--color-green)", label: "Released" },
            { value: Number(outstanding > 0n ? outstanding : 0n), color: "rgba(18,20,23,.1)", label: "Committed" },
            { value: Number(grant.totalForfeited), color: "rgba(212,61,61,.5)", label: "Rejected" },
          ]}
        />
        <div className="mt-4 flex items-center gap-4 text-xs text-fg-3">
          <span className="flex items-center gap-1.5">
            <Layers className="size-3.5" />
            {grant.paidCount}/{grant.milestoneCount} milestones
          </span>
          <span>{deps.size} {deps.size === 1 ? "dependency" : "dependencies"}</span>
          <span className="ml-auto">{timeAgo(grant.createdAt)}</span>
        </div>
      </Card>
    </Link>
  );
}

export function GrantCardSkeleton() {
  return (
    <Card className="p-5">
      <div className="skeleton h-4 w-1/2 rounded" />
      <div className="skeleton mt-3 h-3 w-full rounded" />
      <div className="skeleton mt-2 h-3 w-2/3 rounded" />
      <div className="skeleton mt-6 h-6 w-1/3 rounded" />
      <div className="skeleton mt-3 h-2 w-full rounded-full" />
    </Card>
  );
}
