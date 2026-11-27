"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Ban, CircleDollarSign, GitBranch, Lock, Network, Receipt, Undo2, Vault } from "lucide-react";
import { useMemo, useState } from "react";
import { bundleGrant, useClient, useProtocol, useRefresh, useUsdcBalance, type GrantBundle } from "@/lib/data";
import { repoName, timeAgo, usd } from "@/lib/format";
import { runTx } from "@/lib/tx";
import { FlowGraph } from "@/components/flow";
import { MilestoneCard, PaymentReceipt, useRoles } from "@/components/milestone";
import { GrantStatusBadge } from "@/components/status";
import { Address, Badge, Button, Card, CardHeader, Empty, Modal, ProgressBar, Skeleton, cx } from "@/components/ui";
import { useNow } from "@/lib/use-now";

export default function GrantClient() {
  const { address } = useParams<{ address: string }>();
  const { data, isLoading } = useProtocol();
  const bundle = useMemo(() => (data ? bundleGrant(data, address) : null), [data, address]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-40 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }
  if (!bundle) {
    return (
      <Card>
        <Empty title="Grant not found" body="This address is not a GrantMesh grant on the configured cluster." action={<Button href="/grants">All grants</Button>} />
      </Card>
    );
  }
  return <GrantView bundle={bundle} />;
}

function GrantView({ bundle }: { bundle: GrantBundle }) {
  const { grant, milestones } = bundle;
  const roles = useRoles(grant);
  const [tab, setTab] = useState<"milestones" | "network" | "payments">("milestones");
  const [sel, setSel] = useState(0);
  const vault = grant.totalDeposited - grant.totalReleased - grant.totalWithdrawn;
  const outstanding = grant.totalAllocated - grant.totalReleased - grant.totalForfeited;
  const m = milestones[Math.min(sel, milestones.length - 1)];

  return (
    <div className="space-y-6">
      <Link href="/grants" className="inline-flex items-center gap-1.5 text-xs text-fg-3 hover:text-fg">
        <ArrowLeft className="size-3.5" /> Grants
      </Link>

      {/* Header */}
      <div className="flex flex-col gap-6 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.02em]">{grant.name}</h1>
            <GrantStatusBadge status={grant.status} />
            {roles.isFunder && <Badge tone="violet">You fund this</Badge>}
            {roles.isProject && <Badge tone="accent">Your project</Badge>}
            {roles.isApprover && !roles.isFunder && <Badge tone="sky">You approve</Badge>}
          </div>
          {grant.repoUrl && (
            <a href={grant.repoUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 font-mono text-xs text-fg-3 hover:text-fg">
              <GitBranch className="size-3.5" /> {repoName(grant.repoUrl)}
            </a>
          )}
          {grant.description && <p className="mt-3 text-[14px] leading-relaxed text-fg-2">{grant.description}</p>}
          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 text-xs sm:grid-cols-4">
            {[
              ["Funder", <Address key="f" value={grant.authority} />],
              ["Funded project", <Address key="p" value={grant.project} />],
              ["Approval authority", <Address key="a" value={grant.approver} />],
              ["USDC vault (PDA)", <Address key="v" value={grant.vault} />],
            ].map(([k, v]) => (
              <div key={k as string}>
                <dt className="mb-1 text-fg-3">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        <FunderPanel bundle={bundle} />
      </div>

      {/* Money */}
      <Card className="p-5">
        <div className="grid grid-cols-2 gap-5 md:grid-cols-4">
          <Money label="Deposited" value={grant.totalDeposited} />
          <Money label="Distributed" value={grant.totalReleased} accent />
          <Money label="Held in vault" value={vault} />
          <Money label="Still committed" value={outstanding > 0n ? outstanding : 0n} />
        </div>
        <ProgressBar
          className="mt-5 h-2.5"
          segments={[
            { value: Number(grant.totalReleased), color: "#3ee8a5", label: "Distributed" },
            { value: Number(outstanding > 0n ? outstanding : 0n), color: "rgba(255,255,255,.16)", label: "Committed" },
            { value: Number(grant.totalForfeited), color: "rgba(255,107,107,.55)", label: "Rejected" },
          ]}
        />
        <div className="mt-3 flex flex-wrap gap-4 text-[11px] text-fg-3">
          <Legend color="#3ee8a5" label="Distributed" />
          <Legend color="rgba(255,255,255,.3)" label="Committed to milestones" />
          {grant.totalForfeited > 0n && <Legend color="rgba(255,107,107,.7)" label="Rejected / returnable" />}
          <span className="ml-auto">
            {grant.activatedAt ? `Funded ${timeAgo(grant.activatedAt)}` : `Created ${timeAgo(grant.createdAt)}`} · config v{grant.configNonce}
          </span>
        </div>
      </Card>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-line">
        {([
          ["milestones", "Milestones", milestones.length],
          ["network", "Dependency network", null],
          ["payments", "Payments", bundle.records.length],
        ] as const).map(([k, label, n]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={cx("relative -mb-px h-10 px-3 text-[13px] transition", tab === k ? "text-fg" : "text-fg-3 hover:text-fg-2")}
          >
            {label}
            {n !== null && <span className="tabular ml-1.5 text-fg-3">{n}</span>}
            {tab === k && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded bg-accent" />}
          </button>
        ))}
      </div>

      {tab === "milestones" && (
        <div className="relative space-y-4 animate-fade-up">
          <div className="absolute bottom-6 left-[13px] top-6 w-px bg-line-2" />
          {milestones.map((ms) => (
            <MilestoneCard key={ms.address.toBase58()} grant={grant} m={ms} />
          ))}
        </div>
      )}

      {tab === "network" && m && (
        <Card className="animate-fade-up">
          <CardHeader
            title="Where each milestone's money goes"
            hint="Committed on-chain before funding. Band thickness = basis-point share."
            icon={<Network className="size-4" />}
            action={
              <div className="flex gap-1">
                {milestones.map((x, i) => (
                  <button key={i} onClick={() => setSel(i)} className={cx("h-7 rounded-lg px-2.5 text-[11px]", sel === i ? "bg-white/[0.08] text-fg" : "text-fg-3 hover:text-fg")}>
                    M{i + 1}
                  </button>
                ))}
              </div>
            }
          />
          <div className="p-5 sm:p-8">
            {m.distribution ? (
              <FlowGraph
                amount={m.amount}
                recipients={m.distribution.recipients}
                sourceLabel={`Milestone ${m.index + 1}`}
                sourceSub={m.status === "paid" ? `Paid ${timeAgo(m.paidAt)}` : m.status === "rejected" ? "Rejected: not paid" : m.title.slice(0, 28)}
                state={m.status === "paid" ? "paid" : m.status === "rejected" ? "void" : "committed"}
              />
            ) : (
              <Empty title="No distribution registered" />
            )}
            {m.distribution && (
              <p className="mt-4 text-xs text-fg-3">
                Distribution v{m.distribution.version} registered by <Address value={m.distribution.registeredBy} /> · {grant.status === "draft" ? "editable until funded" : "locked"}
              </p>
            )}
          </div>
        </Card>
      )}

      {tab === "payments" && (
        <div className="space-y-3 animate-fade-up">
          {bundle.records.length === 0 ? (
            <Card>
              <Empty icon={<Receipt className="size-5" />} title="No payouts yet" body="Each approved milestone creates an on-chain distribution record and a payout transaction." />
            </Card>
          ) : (
            milestones.filter((x) => x.record).map((x) => (
              <Card key={x.address.toBase58()} className="p-5">
                <div className="mb-3 text-sm font-medium">{x.title}</div>
                <PaymentReceipt m={x} />
              </Card>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function Money({ label, value, accent }: { label: string; value: bigint; accent?: boolean }) {
  return (
    <div>
      <div className="text-xs text-fg-3">{label}</div>
      <div className={cx("tabular mt-1.5 text-[22px] font-semibold tracking-tight", accent && "text-accent")}>
        {usd(value)} <span className="text-xs font-normal text-fg-3">USDC</span>
      </div>
    </div>
  );
}

const Legend = ({ color, label }: { color: string; label: string }) => (
  <span className="flex items-center gap-1.5">
    <span className="size-2 rounded-full" style={{ background: color }} />
    {label}
  </span>
);

/** Funder-only controls, contextual to grant status. */
function FunderPanel({ bundle }: { bundle: GrantBundle }) {
  const { grant } = bundle;
  const { isFunder } = useRoles(grant);
  const client = useClient();
  const refresh = useRefresh();
  const { data: bal } = useUsdcBalance(client.wallet, grant.mint);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const now = useNow();
  const cancelBlocked =
    grant.approvedUnpaid > 0
      ? "Release approved milestones before cancelling."
      : grant.submittedCount > 0
        ? "Cancel is unavailable while submitted work is awaiting review."
        : now < grant.resubmitDeadline
          ? `The project can resubmit until ${new Date(grant.resubmitDeadline * 1000).toLocaleString()}. Cancel is available after that.`
          : null;
  if (!isFunder) return null;

  const ledger = grant.totalDeposited - grant.totalReleased - grant.totalWithdrawn;
  const owed = grant.totalAllocated - grant.totalReleased - grant.totalForfeited;
  const withdrawable = grant.status === "active" ? (ledger > owed ? ledger - owed : 0n) : grant.status === "draft" ? 0n : ledger;
  const toDeposit = grant.totalAllocated > grant.totalDeposited ? grant.totalAllocated - grant.totalDeposited : 0n;

  const act = async (key: string, label: string, fn: () => Promise<string[]>) => {
    setBusy(key);
    const r = await runTx(label, fn);
    setBusy(null);
    if (r) refresh();
    return r;
  };

  return (
    <Card className="w-full shrink-0 p-5 xl:w-[320px]">
      <div className="mb-1 flex items-center gap-2 text-[13px] font-medium">
        <Vault className="size-4 text-fg-3" /> Funder controls
      </div>
      {grant.status === "draft" && (
        <>
          <p className="text-xs leading-relaxed text-fg-3">
            Funding locks configuration v{grant.configNonce}. If the project changes a split first, the deposit is refused and you review again.
          </p>
          <Button
            className="mt-4 w-full"
            variant="primary"
            loading={busy === "fund"}
            disabled={grant.configuredCount !== grant.milestoneCount || (bal !== undefined && bal < toDeposit)}
            onClick={() => act("fund", "Funding grant…", async () => client.send([await client.depositIx(grant.address, grant.mint, toDeposit, grant.configNonce)]))}
          >
            <Lock className="size-4" /> Fund {usd(toDeposit)} USDC
          </Button>
          {bal !== undefined && bal < toDeposit && <p className="mt-2 text-xs text-warn">Wallet holds {usd(bal)} USDC.</p>}
        </>
      )}
      {grant.status !== "draft" && (
        <p className="text-xs leading-relaxed text-fg-3">
          {grant.status === "active"
            ? "Recipients are locked. You can withdraw surplus above unpaid milestones, or cancel the grant."
            : "This grant is closed. Anything left in the vault can be returned to you."}
        </p>
      )}
      {cancelBlocked && (grant.status === "active" || grant.status === "draft") && (
        <p className="mt-3 text-xs leading-relaxed text-fg-3">{cancelBlocked}</p>
      )}
      <div className="mt-4 space-y-2">
        {grant.status !== "draft" && (
          <Button
            className="w-full"
            variant="secondary"
            disabled={withdrawable <= 0n}
            loading={busy === "withdraw"}
            onClick={() => act("withdraw", "Withdrawing funds…", async () => client.send([await client.withdrawIx(grant.address, grant.mint)]))}
          >
            <Undo2 className="size-4" /> Withdraw {usd(withdrawable)} USDC
          </Button>
        )}
        {(grant.status === "active" || grant.status === "draft") && (
          <Button
            className="w-full"
            variant="ghost"
            onClick={() => setConfirmCancel(true)}
            disabled={!!cancelBlocked}
            title={cancelBlocked ?? undefined}
          >
            <Ban className="size-4" /> Cancel grant
          </Button>
        )}
      </div>
      <Modal open={confirmCancel} onClose={() => setConfirmCancel(false)} title="Cancel this grant?">
        <p className="text-[13px] leading-relaxed text-fg-2">
          Cancelling stops all future milestone submissions and approvals. Paid milestones are unaffected. You can then withdraw the remaining{" "}
          <b className="text-fg">{usd(ledger)} USDC</b>. This cannot be undone.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmCancel(false)}>Keep grant</Button>
          <Button
            variant="danger"
            loading={busy === "cancel"}
            onClick={async () => {
              const r = await act("cancel", "Cancelling grant…", async () => client.send([await client.cancelIx(grant.address)]));
              if (r) setConfirmCancel(false);
            }}
          >
            <CircleDollarSign className="size-4" /> Cancel grant
          </Button>
        </div>
      </Modal>
    </Card>
  );
}
