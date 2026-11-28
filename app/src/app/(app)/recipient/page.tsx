"use client";

import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { ArrowUpRight, CheckCircle2, Clock, Coins, FolderGit2, Wallet2 } from "lucide-react";
import { useMemo } from "react";
import { splitAmount } from "@unicornmesh/sdk";
import { projectByWallet, useCreationSignature, useProtocol, useUsdcBalance } from "@/lib/data";
import { pct, timeAgo, usd } from "@/lib/format";
import { MilestoneStatusBadge } from "@/components/status";
import { WalletButton } from "@/components/wallet-button";
import { Badge, Button, Card, CardHeader, Empty, PageHeader, Skeleton, Stat, TxLink } from "@/components/ui";
import type { PublicKey } from "@solana/web3.js";

export default function RecipientPage() {
  const { publicKey } = useWallet();
  const { data, isLoading } = useProtocol();
  const { data: bal } = useUsdcBalance(publicKey);

  const view = useMemo(() => {
    if (!data || !publicKey) return null;
    const me = publicKey.toBase58();
    const allocations = data.distributions.flatMap((d) => {
      const idx = d.recipients.findIndex((r) => r.wallet.toBase58() === me);
      if (idx < 0) return [];
      const m = data.milestones.find((x) => x.address.equals(d.milestone));
      const g = data.grants.find((x) => x.address.equals(d.grant));
      if (!m || !g) return [];
      const share = splitAmount(m.amount, d.recipients)[idx];
      const rec = data.records.find((r) => r.milestone.equals(m.address));
      const received = rec ? rec.amounts[rec.recipients.findIndex((w) => w.toBase58() === me)] ?? 0n : 0n;
      return [{ g, m, r: d.recipients[idx], share, received, rec }];
    });
    const received = allocations.reduce((a, x) => a + x.received, 0n);
    const pending = allocations
      .filter((x) => !x.rec && x.m.status !== "rejected" && x.g.status !== "cancelled" && x.g.status !== "draft")
      .reduce((a, x) => a + x.share, 0n);
    const grants = new Set(allocations.map((x) => x.g.address.toBase58())).size;
    return { allocations, received, pending, grants };
  }, [data, publicKey]);

  if (!publicKey) {
    return (
      <>
        <PageHeader eyebrow="My funding" title="Recipient dashboard" body="Projects and dependency maintainers can see every allocation committed to their wallet, and every payment received." />
        <Card>
          <Empty icon={<Wallet2 className="size-5" />} title="Connect your wallet" body="See allocations and payments for your project or dependency." action={<WalletButton />} />
        </Card>
      </>
    );
  }

  const profile = projectByWallet(data, publicKey);

  return (
    <>
      <PageHeader
        eyebrow="My funding"
        title={profile ? profile.name : "Recipient dashboard"}
        body="Every allocation below is committed on-chain. Payments arrive in your USDC token account the moment a milestone is approved."
        actions={!profile && <Button href="/projects" variant="outline"><FolderGit2 className="size-4" /> Register your project</Button>}
      />
      {isLoading || !view ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}</div>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat accent label="Received through UnicornMesh" value={<span className="text-accent-fg">{usd(view.received)}</span>} sub="USDC paid on-chain" icon={<CheckCircle2 className="size-4" />} />
            <Stat label="Committed, not yet paid" value={usd(view.pending)} sub="Pending milestone approvals" icon={<Clock className="size-4" />} />
            <Stat label="Grants that fund you" value={view.grants} sub={`${view.allocations.length} milestone allocations`} icon={<Coins className="size-4" />} />
            <Stat label="Wallet USDC balance" value={bal !== undefined ? usd(bal) : "—"} sub="Current token account balance" icon={<Wallet2 className="size-4" />} />
          </div>

          <Card>
            <CardHeader title="Allocations" hint="Your share of each milestone, as committed in its distribution config" />
            {view.allocations.length === 0 ? (
              <Empty title="No allocations yet" body="When a grant lists your wallet as a project or dependency recipient, it appears here." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-[13px]">
                  <thead className="text-left text-[11px] text-fg-3">
                    <tr className="border-b border-line">
                      <th className="px-5 py-2.5 font-medium">Grant · milestone</th>
                      <th className="px-3 py-2.5 font-medium">Role</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                      <th className="px-3 py-2.5 text-right font-medium">Share</th>
                      <th className="px-3 py-2.5 text-right font-medium">Amount</th>
                      <th className="px-5 py-2.5 text-right font-medium">Payment</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {view.allocations.map((a) => (
                      <tr key={a.m.address.toBase58()} className="hover:bg-fg/[0.015]">
                        <td className="px-5 py-3">
                          <Link href={`/grants/${a.g.address.toBase58()}#m-${a.m.index}`} className="group inline-flex items-center gap-1 font-medium hover:underline underline-offset-4">
                            {a.g.name}
                            <ArrowUpRight className="size-3 text-fg-3 opacity-0 group-hover:opacity-100" />
                          </Link>
                          <div className="text-xs text-fg-3">{a.m.title}</div>
                        </td>
                        <td className="px-3 py-3"><Badge tone={a.r.role === "project" ? "accent" : "violet"}>{a.r.role}</Badge></td>
                        <td className="px-3 py-3"><MilestoneStatusBadge status={a.m.status} /></td>
                        <td className="tabular px-3 py-3 text-right text-fg-2">{pct(a.r.bps)}</td>
                        <td className="tabular px-3 py-3 text-right font-medium">{usd(a.share)}</td>
                        <td className="px-5 py-3 text-right">{a.rec ? <PaidCell record={a.rec.address} at={a.rec.executedAt} amount={a.received} /> : <span className="text-xs text-fg-3">—</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </>
  );
}

function PaidCell({ record, at, amount }: { record: PublicKey; at: number; amount: bigint }) {
  const { data: sig } = useCreationSignature(record);
  return (
    <div className="flex flex-col items-end gap-0.5">
      <span className="tabular text-xs font-medium text-accent-fg">+{usd(amount)} · {timeAgo(at)}</span>
      {sig && <TxLink sig={sig} label="tx" />}
    </div>
  );
}
