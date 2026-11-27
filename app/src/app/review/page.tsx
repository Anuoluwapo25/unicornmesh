"use client";

import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { ClipboardCheck, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { bundleGrant, useProtocol } from "@/lib/data";
import { timeAgo, usd } from "@/lib/format";
import { EvidenceBlock, ReleaseButton, ReviewActions, type MilestoneRow } from "@/components/milestone";
import { SplitList } from "@/components/flow";
import { MilestoneStatusBadge } from "@/components/status";
import { WalletButton } from "@/components/wallet-button";
import { Card, Empty, PageHeader, Skeleton, cx } from "@/components/ui";
import type { GrantView } from "@grantmesh/sdk";

export default function ReviewPage() {
  const { publicKey } = useWallet();
  const { data, isLoading } = useProtocol();
  const [tab, setTab] = useState<"mine" | "all">("mine");

  const items = useMemo(() => {
    if (!data) return [];
    const out: { grant: GrantView; m: MilestoneRow }[] = [];
    for (const g of data.grants) {
      if (g.status !== "active") continue;
      const b = bundleGrant(data, g.address.toBase58())!;
      for (const m of b.milestones) {
        if (m.status !== "submitted" && m.status !== "approved") continue;
        if (tab === "mine" && !(publicKey && g.approver.equals(publicKey))) continue;
        out.push({ grant: g, m });
      }
    }
    return out.sort((a, b) => a.m.submittedAt - b.m.submittedAt);
  }, [data, publicKey, tab]);

  return (
    <>
      <PageHeader
        eyebrow="Milestone review"
        title="Review queue"
        body="Check the evidence, then approve to pay the project and its dependencies in one transaction. Only the grant's approval authority can sign."
      />
      <div className="mb-5 flex items-center justify-between gap-3">
        <div className="flex rounded-xl bg-elev-2 p-1 ring-1 ring-line">
          {(["mine", "all"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={cx("h-8 rounded-lg px-3 text-xs transition", tab === t ? "bg-elev-3 text-fg ring-1 ring-line-2" : "text-fg-3")}>
              {t === "mine" ? "Assigned to me" : "All open submissions"}
            </button>
          ))}
        </div>
        <div className="hidden items-center gap-1.5 text-xs text-fg-3 sm:flex">
          <ShieldCheck className="size-3.5 text-accent" /> AI never approves. A human signer always does.
        </div>
      </div>

      {tab === "mine" && !publicKey ? (
        <Card>
          <Empty icon={<ClipboardCheck className="size-5" />} title="Connect the approver wallet" body="Milestones assigned to your wallet appear here." action={<WalletButton />} />
        </Card>
      ) : isLoading ? (
        <div className="space-y-4">{[0, 1].map((i) => <Skeleton key={i} className="h-56 rounded-2xl" />)}</div>
      ) : items.length === 0 ? (
        <Card>
          <Empty icon={<ClipboardCheck className="size-5" />} title="The queue is clear" body="When a project submits a milestone, it shows up here for review." />
        </Card>
      ) : (
        <div className="space-y-4">
          {items.map(({ grant, m }) => {
            const mine = !!publicKey && grant.approver.equals(publicKey);
            return (
              <Card key={m.address.toBase58()} className="overflow-hidden animate-fade-up">
                <div className="grid lg:grid-cols-[1fr_360px]">
                  <div className="space-y-4 p-5">
                    <div>
                      <Link href={`/grants/${grant.address.toBase58()}`} className="text-xs text-fg-3 hover:text-fg">
                        {grant.name} · Milestone {m.index + 1}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <h3 className="text-[16px] font-medium tracking-tight">{m.title}</h3>
                        <MilestoneStatusBadge status={m.status} />
                      </div>
                      {m.description && (
                        <div className="mt-3 rounded-xl bg-white/[0.02] p-3 text-[13px] text-fg-2 ring-1 ring-line">
                          <div className="mb-1 text-[11px] text-fg-3">Acceptance criteria</div>
                          {m.description}
                        </div>
                      )}
                    </div>
                    <EvidenceBlock m={m} />
                  </div>
                  <div className="border-t border-line bg-white/[0.012] p-5 lg:border-l lg:border-t-0">
                    <div className="text-xs text-fg-3">Releases on approval</div>
                    <div className="tabular mt-1 text-2xl font-semibold">{usd(m.amount)} <span className="text-xs font-normal text-fg-3">USDC</span></div>
                    <div className="mt-4">{m.distribution && <SplitList amount={m.amount} recipients={m.distribution.recipients} compact />}</div>
                    <div className="mt-5">
                      {m.status === "submitted" && mine && <ReviewActions grant={grant} m={m} layout="stack" />}
                      {m.status === "approved" && publicKey && <ReleaseButton grant={grant} m={m} />}
                      {m.status === "submitted" && !mine && <p className="text-xs text-fg-3">Waiting on the approval authority. Submitted {timeAgo(m.submittedAt)}.</p>}
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
