"use client";

import Link from "next/link";
import { ArrowRight, ArrowUpRight, CheckCircle2, CircleDollarSign, ClipboardCheck, Coins, GitPullRequest, Layers, Plus, Send } from "lucide-react";
import { useProtocol } from "@/lib/data";
import { colorFor, timeAgo, usd } from "@/lib/format";
import { GrantCard, GrantCardSkeleton } from "@/components/grant-card";
import { Button, Card, CardHeader, Empty, PageHeader, Skeleton, Stat } from "@/components/ui";

export default function Dashboard() {
  const { data, isLoading, error } = useProtocol();
  const grants = data?.grants ?? [];
  const deposited = grants.reduce((a, g) => a + g.totalDeposited, 0n);
  const distributed = grants.reduce((a, g) => a + g.totalReleased, 0n);
  const active = grants.filter((g) => g.status === "active");
  const pending = data?.milestones.filter((m) => m.status === "submitted") ?? [];
  const recipients = new Set(data?.distributions.flatMap((d) => d.recipients.map((r) => r.wallet.toBase58())) ?? []);


  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Dashboard"
        title={<>Ecosystem <em>at a glance.</em></>}
        body="Every grant, milestone and payment on UnicornMesh, read live from Solana."
        actions={<Button href="/grants/new" variant="primary"><Plus className="size-4" /> Start a grant</Button>}
      />

      {error && (
        <Card className="border-danger/30 p-4 text-sm text-danger">
          Could not read the UnicornMesh program from the RPC endpoint. Check NEXT_PUBLIC_RPC_URL and NEXT_PUBLIC_PROGRAM_ID.
        </Card>
      )}

      {/* Stats */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {isLoading ? (
          Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-[112px] rounded-2xl" />)
        ) : (
          <>
            <Stat label="Total grants" value={grants.length} sub={`${data?.projects.length ?? 0} registered projects`} icon={<Layers className="size-4" />} />
            <Stat label="Committed" value={usd(deposited, true)} sub="USDC put into grants" icon={<Coins className="size-4" />} />
            <Stat accent label="Paid out" value={<span className="text-[#3ee8a5]">{usd(distributed, true)}</span>} sub={`USDC to ${recipients.size} projects and maintainers`} icon={<Send className="size-4" />} />
            <Stat label="Active grants" value={active.length} sub={`${grants.filter((g) => g.status === "completed").length} completed`} icon={<CircleDollarSign className="size-4" />} />
            <Stat label="Awaiting review" value={<span className={pending.length ? "text-warn" : undefined}>{pending.length}</span>} sub="Milestones ready to approve" icon={<ClipboardCheck className="size-4" />} />
          </>
        )}
      </section>

      <section className="grid items-start gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader title="Recent payments" hint="Each one is a public record on Solana" action={<Button href="/recipient" size="sm" variant="ghost">My funding <ArrowUpRight className="size-3.5" /></Button>} />
          {isLoading ? (
            <div className="space-y-3 p-5">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
          ) : !data?.records.length ? (
            <Empty icon={<Send className="size-5" />} title="No payments yet" body="When a funder approves a milestone, the payment to the project and its dependencies shows up here." />
          ) : (
            <ul className="divide-y divide-line">
              {data.records.slice(0, 6).map((r) => {
                const g = grants.find((g) => g.address.equals(r.grant));
                const d = data.distributions.find((d) => d.milestone.equals(r.milestone));
                return (
                  <li key={r.address.toBase58()} className="flex items-center gap-4 px-5 py-3.5">
                    <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent/10 ring-1 ring-accent/20">
                      <CheckCircle2 className="size-4 text-accent" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <Link href={`/grants/${r.grant.toBase58()}`} className="block truncate text-[13px] font-medium hover:underline underline-offset-4">
                        {g?.name ?? "Grant"} · Milestone {r.milestoneIndex + 1}
                      </Link>
                      <div className="mt-1 flex items-center gap-1.5">
                        {r.amounts.map((a, i) => (
                          <span key={i} className="tabular inline-flex items-center gap-1 text-[11px] text-fg-3">
                            <span className="size-1.5 rounded-full" style={{ background: colorFor(i) }} />
                            {d?.recipients[i]?.label ?? "Recipient"} {usd(a)}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="tabular text-sm font-semibold">{usd(r.total)}</div>
                      <div className="text-[11px] text-fg-3">{timeAgo(r.executedAt)}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Pending approvals" hint="Finished work waiting for the funder to review" action={<Button href="/review" size="sm" variant="ghost">Review <ArrowUpRight className="size-3.5" /></Button>} />
          {isLoading ? (
            <div className="space-y-3 p-5">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
          ) : !pending.length ? (
            <Empty icon={<ClipboardCheck className="size-5" />} title="Nothing to review" body="Projects submit GitHub PRs or releases as evidence. They show up here." />
          ) : (
            <ul className="divide-y divide-line">
              {pending.slice(0, 6).map((m) => {
                const g = grants.find((g) => g.address.equals(m.grant));
                return (
                  <li key={m.address.toBase58()}>
                    <Link href={`/grants/${m.grant.toBase58()}#m-${m.index}`} className="flex items-center gap-3 px-5 py-3.5 transition hover:bg-fg/[0.02]">
                      <GitPullRequest className="size-4 text-warn" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium">{m.title}</div>
                        <div className="truncate text-[11px] text-fg-3">{g?.name} · submitted {timeAgo(m.submittedAt)}</div>
                      </div>
                      <div className="tabular text-sm font-medium">{usd(m.amount)}</div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </section>

      <section>
        <div className="mb-4 flex items-end justify-between">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Active grants</h2>
            <p className="text-[13px] text-fg-3">Funded and locked: recipients cannot change.</p>
          </div>
          <Button href="/grants" size="sm" variant="ghost">All grants <ArrowRight className="size-3.5" /></Button>
        </div>
        {isLoading ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <GrantCardSkeleton key={i} />)}</div>
        ) : active.length ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {active.slice(0, 6).map((g) => <GrantCard key={g.address.toBase58()} grant={g} protocol={data!} />)}
          </div>
        ) : (
          <Card>
            <Empty icon={<Layers className="size-5" />} title="No active grants yet" body="Create a grant, add milestones and register the dependencies that share each payout." action={<Button href="/grants/new" variant="primary">Create the first grant</Button>} />
          </Card>
        )}
      </section>
    </div>
  );
}

