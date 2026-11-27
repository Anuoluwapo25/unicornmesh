"use client";

import Link from "next/link";
import { ArrowRight, ArrowUpRight, CheckCircle2, CircleDollarSign, ClipboardCheck, Coins, GitPullRequest, Layers, Lock, Network, Send, Sparkles } from "lucide-react";
import { PublicKey } from "@solana/web3.js";
import { useProtocol, useCreationSignature } from "@/lib/data";
import { colorFor, timeAgo, usd } from "@/lib/format";
import { FlowGraph } from "@/components/flow";
import { GrantCard, GrantCardSkeleton } from "@/components/grant-card";
import { Button, Card, CardHeader, Empty, Skeleton, Stat, TxLink } from "@/components/ui";
import type { RecordView } from "@grantmesh/sdk";

const EXAMPLE = [
  { wallet: new PublicKey("11111111111111111111111111111112"), bps: 6000, role: "project" as const, label: "Project team", repoUrl: "" },
  { wallet: new PublicKey("SysvarC1ock11111111111111111111111111111111"), bps: 2500, role: "dependency" as const, label: "Upstream library", repoUrl: "" },
  { wallet: new PublicKey("SysvarRent111111111111111111111111111111111"), bps: 1500, role: "dependency" as const, label: "Infra dependency", repoUrl: "" },
];

export default function Dashboard() {
  const { data, isLoading, error } = useProtocol();
  const grants = data?.grants ?? [];
  const deposited = grants.reduce((a, g) => a + g.totalDeposited, 0n);
  const distributed = grants.reduce((a, g) => a + g.totalReleased, 0n);
  const active = grants.filter((g) => g.status === "active");
  const pending = data?.milestones.filter((m) => m.status === "submitted") ?? [];
  const recipients = new Set(data?.distributions.flatMap((d) => d.recipients.map((r) => r.wallet.toBase58())) ?? []);

  // Hero shows the most recent real payout; otherwise a clearly-labelled illustration.
  const latest = data?.records[0];
  const latestDist = latest && data?.distributions.find((d) => d.milestone.equals(latest.milestone));
  const latestGrant = latest && grants.find((g) => g.address.equals(latest.grant));

  return (
    <div className="space-y-8">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl border border-line bg-elev/60">
        <div className="dot-grid absolute inset-0" />
        <div className="relative grid gap-10 p-6 sm:p-10 2xl:grid-cols-[1fr_1.2fr] 2xl:items-center">
          <div className="animate-fade-up">
            <div className="inline-flex items-center gap-2 rounded-full bg-accent/10 px-3 py-1 text-xs font-medium text-accent ring-1 ring-accent/20">
              <Sparkles className="size-3.5" />
              Programmable funding for open-source ecosystems
            </div>
            <h1 className="mt-5 text-[34px] font-semibold leading-[1.08] tracking-[-0.03em] [text-wrap:balance] sm:text-[42px]">
              Fund the work,{" "}
              <span className="bg-gradient-to-r from-accent via-[#7fd9e8] to-violet bg-clip-text text-transparent">and the code it stands on.</span>
            </h1>
            <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-fg-2">
              Funders escrow USDC on Solana against milestones. When a milestone is approved, the program pays the project
              <em className="not-italic text-fg"> and </em>the upstream dependencies it relies on, by percentages fixed before a single dollar moved.
            </p>
            <div className="mt-7 flex flex-wrap gap-2.5">
              <Button href="/grants/new" variant="primary" size="lg">
                Create a grant <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
              </Button>
              <Button href="/network" variant="outline" size="lg">
                <Network className="size-4" /> Explore the network
              </Button>
            </div>
          </div>
          <div className="animate-fade-up [animation-delay:120ms]">
            <div className="mb-3 flex items-center justify-between text-xs text-fg-3">
              <span>{latest ? `Latest payout · ${latestGrant?.name ?? ""}` : "Illustration · how a 400 USDC milestone splits"}</span>
              {latest && <LatestSig record={latest} />}
            </div>
            <FlowGraph
              amount={latest ? latest.total : 400_000_000n}
              recipients={latestDist ? latestDist.recipients : EXAMPLE}
              sourceLabel={latest ? `Milestone ${latest.milestoneIndex + 1}` : "Milestone 1"}
              sourceSub={latest ? `Paid ${timeAgo(latest.executedAt)}` : "Approved by funder"}
              state={latest ? "paid" : "preview"}
            />
          </div>
        </div>
      </section>

      {error && (
        <Card className="border-danger/30 p-4 text-sm text-danger">
          Could not read the GrantMesh program from the RPC endpoint. Check NEXT_PUBLIC_RPC_URL and NEXT_PUBLIC_PROGRAM_ID.
        </Card>
      )}

      {/* Stats */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {isLoading ? (
          Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-[112px] rounded-2xl" />)
        ) : (
          <>
            <Stat label="Total grants" value={grants.length} sub={`${data?.projects.length ?? 0} registered projects`} icon={<Layers className="size-4" />} />
            <Stat label="Funding deposited" value={usd(deposited, true)} sub="USDC held or paid out" icon={<Coins className="size-4" />} />
            <Stat accent label="Distributed on-chain" value={<span className="text-accent">{usd(distributed, true)}</span>} sub={`to ${recipients.size} recipient wallets`} icon={<Send className="size-4" />} />
            <Stat label="Active grants" value={active.length} sub={`${grants.filter((g) => g.status === "completed").length} completed`} icon={<CircleDollarSign className="size-4" />} />
            <Stat label="Pending approvals" value={<span className={pending.length ? "text-warn" : undefined}>{pending.length}</span>} sub="Milestones awaiting review" icon={<ClipboardCheck className="size-4" />} />
          </>
        )}
      </section>

      <section className="grid items-start gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader title="Recent distributions" hint="Every row is an on-chain payout record" action={<Button href="/recipient" size="sm" variant="ghost">My funding <ArrowUpRight className="size-3.5" /></Button>} />
          {isLoading ? (
            <div className="space-y-3 p-5">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
          ) : !data?.records.length ? (
            <Empty icon={<Send className="size-5" />} title="No payouts yet" body="When a funder approves a milestone, the split payout appears here with its transaction." />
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
          <CardHeader title="Pending approvals" hint="Submitted milestones waiting on the approval authority" action={<Button href="/review" size="sm" variant="ghost">Review <ArrowUpRight className="size-3.5" /></Button>} />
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
                    <Link href={`/grants/${m.grant.toBase58()}#m-${m.index}`} className="flex items-center gap-3 px-5 py-3.5 transition hover:bg-white/[0.02]">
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

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { icon: Layers, t: "1 · Define milestones", b: "Funder sets milestones and how much each is worth." },
          { icon: Network, t: "2 · Register dependencies", b: "Project and funder agree on basis-point splits to upstream maintainers." },
          { icon: Lock, t: "3 · Fund and lock", b: "USDC moves into a PDA vault. Recipients are frozen from this point." },
          { icon: Send, t: "4 · Approve and distribute", b: "One approval pays everyone in a single Solana transaction." },
        ].map((s) => (
          <Card key={s.t} className="p-5">
            <s.icon className="size-4 text-accent" />
            <div className="mt-3 text-[13px] font-medium">{s.t}</div>
            <p className="mt-1 text-[13px] leading-relaxed text-fg-3">{s.b}</p>
          </Card>
        ))}
      </section>
    </div>
  );
}

function LatestSig({ record }: { record: RecordView }) {
  const { data: sig } = useCreationSignature(record.address);
  return sig ? <TxLink sig={sig} label="Transaction" /> : null;
}
