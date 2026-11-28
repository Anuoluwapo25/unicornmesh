"use client";

import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { useParams } from "next/navigation";
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  CircleDollarSign,
  ClipboardCheck,
  Eye,
  GitBranch,
  Lock,
  Send,
  ShieldCheck,
  Undo2,
  Users,
  Wallet,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import type { PublicKey } from "@solana/web3.js";
import { splitAmount, type Role } from "@unicornmesh/sdk";
import { bundleGrant, useClient, useProtocol, useRefresh, useUsdcBalance, type GrantBundle, type Protocol } from "@/lib/data";
import { explorerUrl } from "@/lib/config";
import { colorFor, pct, repoName, short, timeAgo, usd } from "@/lib/format";
import { runTx } from "@/lib/tx";
import { useNow } from "@/lib/use-now";
import { FlowGraph } from "@/components/flow";
import { MilestoneCard, fmtDuration, useRoles } from "@/components/milestone";
import { GrantStatusBadge } from "@/components/status";
import { OpenCallPanel } from "@/components/open-call";
import { isOpenCall } from "@unicornmesh/sdk";
import { WalletButton } from "@/components/wallet-button";
import { Badge, Button, Card, Empty, Modal, Skeleton, cx } from "@/components/ui";

export default function GrantClient() {
  const { address } = useParams<{ address: string }>();
  const { data, isLoading } = useProtocol();
  const bundle = useMemo(() => (data ? bundleGrant(data, address) : null), [data, address]);

  if (isLoading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-64 rounded-[32px]" />
        <Skeleton className="h-24 rounded-[28px]" />
        <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
          <Skeleton className="h-96 rounded-[28px]" />
          <Skeleton className="h-96 rounded-[28px]" />
        </div>
      </div>
    );
  }
  if (!bundle || !data) {
    return (
      <Card>
        <Empty title="We couldn't find this grant" body="The link may be wrong, or the grant may be on a different network." action={<Button href="/grants" variant="primary">Browse grants</Button>} />
      </Card>
    );
  }
  return <GrantView bundle={bundle} protocol={data} />;
}

/* ───────────────────────── helpers ───────────────────────── */

interface Person {
  wallet: PublicKey;
  label: string;
  role: Role;
  repoUrl: string;
  color: string;
  bps: number;
  total: bigint;
  received: bigint;
}

/** Everyone who receives money from this grant, with totals across all milestones. */
function usePeople(bundle: GrantBundle): Person[] {
  return useMemo(() => {
    const map = new Map<string, Person>();
    for (const m of bundle.milestones) {
      if (!m.distribution) continue;
      const shares = splitAmount(m.amount, m.distribution.recipients);
      m.distribution.recipients.forEach((r, i) => {
        const k = r.wallet.toBase58();
        if (!map.has(k)) {
          map.set(k, { wallet: r.wallet, label: r.label, role: r.role, repoUrl: r.repoUrl, color: colorFor(map.size), bps: r.bps, total: 0n, received: 0n });
        }
        const p = map.get(k)!;
        if (m.status !== "rejected") p.total += shares[i];
        if (m.record) {
          const j = m.record.recipients.findIndex((w) => w.equals(r.wallet));
          if (j >= 0) p.received += m.record.amounts[j];
        }
      });
    }
    return [...map.values()];
  }, [bundle]);
}

const initials = (s: string) =>
  s
    .replace(/[^a-zA-Z0-9 -]/g, " ")
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

function Avatar({ label, color, size = 40 }: { label: string; color: string; size?: number }) {
  return (
    <span
      className="grid shrink-0 place-items-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, background: color, fontSize: size * 0.36 }}
      aria-hidden
    >
      {initials(label)}
    </span>
  );
}

function ProgressRing({ value, size = 132 }: { value: number; size?: number }) {
  const r = (size - 14) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" style={{ stroke: "var(--color-line-2)" }} strokeWidth={12} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        style={{ stroke: "var(--color-green)", transition: "stroke-dashoffset 1s cubic-bezier(.2,.8,.2,1)" }}
        strokeWidth={12}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.min(1, Math.max(0, value)))}
      />
    </svg>
  );
}

/* ───────────────────────── page ───────────────────────── */

function GrantView({ bundle, protocol }: { bundle: GrantBundle; protocol: Protocol }) {
  const { grant, milestones } = bundle;
  const roles = useRoles(grant);
  const people = usePeople(bundle);
  const projectName = protocol.projects.find((p) => p.owner.equals(grant.project))?.name ?? people.find((p) => p.role === "project")?.label ?? short(grant.project);
  const paidFrac = grant.totalAllocated > 0n ? Number(grant.totalReleased) / Number(grant.totalAllocated) : 0;
  const stillToPay = grant.totalAllocated - grant.totalReleased - grant.totalForfeited;

  return (
    <div className="space-y-6">
      <Link href="/grants" className="inline-flex items-center gap-1.5 text-[14px] font-medium text-fg-2 hover:text-fg">
        <ArrowLeft className="size-4" /> All grants
      </Link>

      {/* Header */}
      <section className="card relative overflow-hidden rounded-[32px]">
        <div className="pointer-events-none absolute -right-24 -top-32 size-[420px] rounded-full bg-green/15 blur-[90px]" />
        <div className="pointer-events-none absolute -bottom-40 left-1/3 size-[380px] rounded-full bg-accent/15 blur-[90px]" />
        <div className="relative grid gap-8 p-6 sm:p-10 lg:grid-cols-[1fr_auto] lg:items-center">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {isOpenCall(grant) ? <Badge tone="warn" dot>Open call</Badge> : <GrantStatusBadge status={grant.status} />}
              {roles.isFunder && <Badge tone="violet">You fund this</Badge>}
              {roles.isProject && <Badge tone="accent">Your project</Badge>}
              {roles.isApprover && !roles.isFunder && <Badge tone="sky">You approve</Badge>}
            </div>
            <h1 className="mt-4 text-[34px] font-semibold leading-[1.05] tracking-[-0.035em] [text-wrap:balance] sm:text-[48px]">{grant.name}</h1>
            {grant.description && <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-fg-2">{grant.description}</p>}
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2.5 rounded-full bg-elev/80 py-1.5 pl-1.5 pr-4 ring-1 ring-line backdrop-blur">
                <Avatar label={isOpenCall(grant) ? "?" : projectName} color={colorFor(0)} size={30} />
                <div className="leading-tight">
                  <div className="text-[11px] text-fg-3">Funded project</div>
                  <div className="text-[14px] font-medium">{isOpenCall(grant) ? "To be chosen from applications" : projectName}</div>
                </div>
              </div>
              {grant.repoUrl && (
                <a
                  href={grant.repoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-full bg-elev/80 px-4 py-2.5 text-[13px] font-medium text-fg-2 ring-1 ring-line backdrop-blur transition hover:text-fg"
                >
                  <GitBranch className="size-4" /> {repoName(grant.repoUrl)} <ArrowUpRight className="size-3.5" />
                </a>
              )}
            </div>
          </div>

          <div className="flex items-center gap-6 rounded-[28px] bg-elev/85 p-6 ring-1 ring-line backdrop-blur sm:p-7">
            <div className="relative">
              <ProgressRing value={paidFrac} />
              <div className="absolute inset-0 grid place-items-center text-center">
                <div>
                  <div className="tabular text-[26px] font-semibold leading-none">{Math.round(paidFrac * 100)}%</div>
                  <div className="mt-1 text-[12px] text-fg-3">paid</div>
                </div>
              </div>
            </div>
            <div className="space-y-3">
              <div>
                <div className="text-[13px] text-fg-3">Total grant</div>
                <div className="tabular text-[30px] font-semibold leading-tight tracking-[-0.03em]">
                  {usd(grant.totalAllocated)} <span className="text-[14px] font-medium text-fg-3">USDC</span>
                </div>
              </div>
              <div className="space-y-1.5 text-[14px]">
                <Line color="var(--color-green)" label="Paid out" value={grant.totalReleased} />
                <Line color="var(--color-line-2)" label="Still to pay" value={stillToPay > 0n ? stillToPay : 0n} />
                {grant.totalForfeited > 0n && <Line color="var(--color-danger)" label="Not paid (rejected)" value={grant.totalForfeited} />}
              </div>
            </div>
          </div>
        </div>
      </section>

      <RoleBanner bundle={bundle} people={people} />

      <OpenCallPanel grant={grant} milestones={bundle.milestones} />

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_380px]">
        {/* Main column */}
        <div className="min-w-0 space-y-6">
          <div className="flex items-end justify-between gap-4 px-1">
            <div>
              <h2 className="text-[24px] font-semibold tracking-tight">Milestones</h2>
              <p className="mt-1 text-[15px] text-fg-2">
                {grant.paidCount} of {grant.milestoneCount} paid · each one pays the project and its dependencies together
              </p>
            </div>
          </div>
          <div className="space-y-4">
            {milestones.map((ms) => (
              <MilestoneCard key={ms.address.toBase58()} grant={grant} m={ms} />
            ))}
          </div>
          <MoneyFlow bundle={bundle} />
        </div>

        {/* Sidebar */}
        <aside className="space-y-5 lg:sticky lg:top-24">
          <FunderPanel bundle={bundle} />
          <PeopleCard people={people} />
          <ActivityCard bundle={bundle} />
          <VerifyCard bundle={bundle} />
        </aside>
      </div>
    </div>
  );
}

function Line({ color, label, value }: { color: string; label: string; value: bigint }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="size-2.5 rounded-full" style={{ background: color }} />
      <span className="text-fg-2">{label}</span>
      <span className="tabular ml-auto pl-4 font-semibold">{usd(value)}</span>
    </div>
  );
}

/* ───────────────────────── role banner ───────────────────────── */

function RoleBanner({ bundle, people }: { bundle: GrantBundle; people: Person[] }) {
  const { grant, milestones } = bundle;
  const { me, isFunder, isApprover, isProject } = useRoles(grant);
  const now = useNow();
  const scrollTo = (i: number) => document.getElementById(`m-${i}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  let tone: "dark" | "green" | "plain" = "plain";
  let icon: ReactNode = <Eye className="size-5" />;
  let title = "";
  let body: ReactNode = null;
  let action: ReactNode = null;

  const toReview = milestones.filter((m) => m.status === "submitted");
  const nextForProject = milestones.find((m) => m.status === "pending" || m.status === "changesRequested");
  const mine = me ? people.find((p) => p.wallet.equals(me)) : undefined;

  if (!me) {
    icon = <Wallet className="size-5" />;
    title = "Are you part of this grant?";
    body = "Connect your wallet to see your next step: submitting work, reviewing it, or tracking what you're owed.";
    action = <WalletButton />;
  } else if (isApprover && grant.status === "active" && toReview.length > 0) {
    tone = "dark";
    icon = <ClipboardCheck className="size-5" />;
    title = toReview.length === 1 ? "A milestone is waiting for your review" : `${toReview.length} milestones are waiting for your review`;
    const due = toReview[0].submittedAt + grant.reviewWindowSecs - now;
    body = due > 0 ? `Please review within ${fmtDuration(due)}. Approving pays everyone instantly.` : "The review window has passed. Anyone can now approve and pay.";
    action = (
      <Button variant="accent" onClick={() => scrollTo(toReview[0].index)}>
        Review now <ArrowDown className="size-4" />
      </Button>
    );
  } else if (grant.status === "draft" && isOpenCall(grant)) {
    tone = "plain";
    icon = <Lock className="size-5" />;
    title = isFunder ? "Pick a project from the applications below" : "This grant is an open call";
    body = isFunder
      ? "Once you select one, it names its dependencies, and you fund the grant from your wallet or over x402."
      : "Projects apply below. The funder selects one, and that project is paid as it hits each milestone.";
  } else if (grant.status === "draft" && grant.configuredCount < grant.milestoneCount) {
    tone = "plain";
    icon = <Lock className="size-5" />;
    title = isProject ? "You were selected. Name your dependencies below" : "Waiting for the payment split";
    body = "The split is shared between the project and the libraries it builds on. Funding locks it.";
  } else if (isFunder && grant.status === "draft") {
    tone = "dark";
    icon = <Lock className="size-5" />;
    title = "Fund this grant to make it live";
    body = "Your deposit locks the milestones and the payment split. The project can start submitting work straight after.";
  } else if (isProject && grant.status === "active" && nextForProject) {
    tone = "dark";
    icon = <Send className="size-5" />;
    title = nextForProject.status === "changesRequested" ? `The funder asked for more on “${nextForProject.title}”` : `Your next step: finish “${nextForProject.title}”`;
    body = `When it's done, submit your pull requests or release. Approval pays you ${mine ? pct(mine.bps) : ""} of ${usd(nextForProject.amount)} USDC, and your dependencies their share.`;
    action = (
      <Button variant="secondary" className="bg-white text-ink ring-0 hover:bg-white/90" onClick={() => scrollTo(nextForProject.index)}>
        Go to milestone <ArrowDown className="size-4" />
      </Button>
    );
  } else if (isProject && toReview.length > 0) {
    tone = "plain";
    icon = <ClipboardCheck className="size-5" />;
    title = "Your work is being reviewed";
    const due = toReview[0].submittedAt + grant.reviewWindowSecs - now;
    body = due > 0 ? `The approver has ${fmtDuration(due)} to respond. If they don't, anyone can approve it and pay you.` : "The review window has passed. You can approve and pay out from the milestone below.";
  } else if (mine) {
    tone = "green";
    icon = <CircleDollarSign className="size-5" />;
    title = mine.role === "project" ? "You're the funded project" : "This grant pays you as a dependency";
    body = (
      <>
        You get {pct(mine.bps)} of each milestone: <b className="text-fg">{usd(mine.total)} USDC</b> in total, <b className="text-accent-fg">{usd(mine.received)} USDC</b> paid so far.
      </>
    );
    action = (
      <Button href="/recipient" variant="secondary">
        All my funding <ArrowUpRight className="size-4" />
      </Button>
    );
  } else if (isFunder) {
    tone = "plain";
    icon = <ShieldCheck className="size-5" />;
    title = grant.status === "active" ? "Your grant is live" : "This grant is closed";
    body = grant.status === "active" ? "You'll be notified here when the project submits work. The payment split is locked." : "Any money left in escrow can be returned to you from the panel on the right.";
  } else {
    title = "You're viewing this grant";
    body = "Everything here is public: who's funded, who gets paid, and every payment made.";
  }

  return (
    <section
      className={cx(
        "flex flex-col gap-5 rounded-[28px] p-6 sm:flex-row sm:items-center sm:p-7",
        tone === "dark" && "bg-ink text-on-ink ring-1 ring-line",
        tone === "green" && "bg-accent-soft",
        tone === "plain" && "card",
      )}
    >
      <span className={cx("grid size-12 shrink-0 place-items-center rounded-2xl", tone === "dark" ? "bg-white/10 text-mint" : tone === "green" ? "bg-elev text-accent-fg" : "bg-elev-2 text-fg")}>{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="text-[18px] font-semibold tracking-tight">{title}</div>
        {body && <div className={cx("mt-1 text-[15px] leading-relaxed", tone === "dark" ? "text-white/70" : "text-fg-2")}>{body}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </section>
  );
}

/* ───────────────────────── sidebar cards ───────────────────────── */

function SideCard({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <Card className="rounded-[28px] p-6">
      <div className="mb-5 flex items-center gap-2.5">
        <span className="grid size-9 place-items-center rounded-xl bg-elev-2 text-fg-2">{icon}</span>
        <h3 className="text-[16px] font-semibold tracking-tight">{title}</h3>
      </div>
      {children}
    </Card>
  );
}

function PeopleCard({ people }: { people: Person[] }) {
  const { publicKey } = useWallet();
  return (
    <SideCard title="Who gets paid" icon={<Users className="size-4" />}>
      <ul className="space-y-4">
        {people.map((p) => {
          const frac = p.total > 0n ? Number(p.received) / Number(p.total) : 0;
          const isMe = publicKey && p.wallet.equals(publicKey);
          return (
            <li key={p.wallet.toBase58()}>
              <div className="flex items-center gap-3">
                <Avatar label={p.label} color={p.color} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[15px] font-medium">{p.label}</span>
                    {isMe && <Badge tone="accent" className="h-5 px-2 text-[11px]">You</Badge>}
                  </div>
                  <div className="text-[13px] text-fg-3">
                    {p.role === "project" ? "Project" : p.role === "dependency" ? "Dependency" : "Contributor"} · {pct(p.bps)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="tabular text-[15px] font-semibold">{usd(p.received)}</div>
                  <div className="tabular text-[12px] text-fg-3">of {usd(p.total)}</div>
                </div>
              </div>
              <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-fg/[0.07]">
                <div className="h-full rounded-full transition-all duration-700" style={{ width: `${frac * 100}%`, background: p.color }} />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-5 text-[13px] leading-relaxed text-fg-3">Locked when the grant was funded. Nobody can change who gets paid.</p>
    </SideCard>
  );
}


function ActivityCard({ bundle }: { bundle: GrantBundle }) {
  const { grant, milestones } = bundle;
  const events: { t: number; text: string; tone: "green" | "warn" | "red" | "plain" }[] = [];
  if (grant.createdAt) events.push({ t: grant.createdAt, text: "Grant created", tone: "plain" });
  if (grant.activatedAt) events.push({ t: grant.activatedAt, text: `Funded with ${usd(grant.totalDeposited)} USDC`, tone: "green" });
  for (const m of milestones) {
    const n = `Milestone ${m.index + 1}`;
    if (m.submittedAt) events.push({ t: m.submittedAt, text: `${n} submitted${m.submissionCount > 1 ? ` (attempt ${m.submissionCount})` : ""}`, tone: "warn" });
    if (m.status === "changesRequested" && m.reviewedAt) events.push({ t: m.reviewedAt, text: `More evidence requested on ${n}`, tone: "warn" });
    if (m.status === "rejected" && m.reviewedAt) events.push({ t: m.reviewedAt, text: `${n} rejected`, tone: "red" });
    if (m.paidAt) events.push({ t: m.paidAt, text: `${usd(m.amount)} USDC paid out for ${n}`, tone: "green" });
    else if (m.approvedAt) events.push({ t: m.approvedAt, text: `${n} approved`, tone: "green" });
  }
  events.sort((a, b) => b.t - a.t);
  return (
    <SideCard title="Activity" icon={<Activity className="size-4" />}>
      <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-line-2">
        {events.slice(0, 8).map((e, i) => (
          <li key={i} className="relative flex gap-3 pl-0">
            <span
              className={cx(
                "relative z-10 mt-1.5 size-[11px] shrink-0 rounded-full ring-4 ring-elev",
                e.tone === "green" ? "bg-accent" : e.tone === "warn" ? "bg-warn" : e.tone === "red" ? "bg-danger" : "bg-fg-3",
              )}
            />
            <div className="min-w-0">
              <div className="text-[14px] leading-snug">{e.text}</div>
              <div className="text-[12px] text-fg-3">{timeAgo(e.t)}</div>
            </div>
          </li>
        ))}
      </ol>
    </SideCard>
  );
}

function VerifyCard({ bundle }: { bundle: GrantBundle }) {
  const { grant } = bundle;
  const links: [string, PublicKey][] = [
    ["Grant record", grant.address],
    ["Escrow account", grant.vault],
    ["Funder", grant.authority],
    ["Approver", grant.approver],
    ["Project wallet", grant.project],
  ];
  return (
    <SideCard title="Verify on Solana" icon={<ShieldCheck className="size-4" />}>
      <ul className="divide-y divide-line">
        {links.map(([k, v]) => (
          <li key={k}>
            <a href={explorerUrl("address", v.toBase58())} target="_blank" rel="noreferrer" className="group flex items-center justify-between gap-3 py-2.5 text-[14px]">
              <span className="text-fg-2 group-hover:text-fg">{k}</span>
              <span className="flex items-center gap-1 font-mono text-[12px] text-fg-3 group-hover:text-fg">
                {short(v)} <ArrowUpRight className="size-3.5" />
              </span>
            </a>
          </li>
        ))}
      </ul>
    </SideCard>
  );
}

/* ───────────────────────── money flow ───────────────────────── */

function MoneyFlow({ bundle }: { bundle: GrantBundle }) {
  const { milestones } = bundle;
  const [sel, setSel] = useState(Math.max(0, milestones.findIndex((m) => m.status !== "paid")));
  const m = milestones[Math.min(sel, milestones.length - 1)];
  if (!m) return null;
  return (
    <Card className="rounded-[28px] p-6 sm:p-8">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-[20px] font-semibold tracking-tight">Where the money goes</h2>
          <p className="mt-1 text-[14px] text-fg-2">Agreed before funding. Thicker lines mean a bigger share.</p>
        </div>
        {milestones.length > 1 && (
          <div className="flex gap-1 self-start rounded-full bg-elev-2 p-1">
            {milestones.map((x, i) => (
              <button
                key={i}
                onClick={() => setSel(i)}
                className={cx("h-9 rounded-full px-4 text-[13px] font-medium transition", sel === i ? "bg-elev text-fg shadow-sm" : "text-fg-3 hover:text-fg")}
              >
                Milestone {i + 1}
              </button>
            ))}
          </div>
        )}
      </div>
      {m.distribution ? (
        <FlowGraph
          amount={m.amount}
          recipients={m.distribution.recipients}
          sourceLabel={`Milestone ${m.index + 1}`}
          sourceSub={m.status === "paid" ? `Paid ${timeAgo(m.paidAt)}` : m.status === "rejected" ? "Not paid" : "Waiting"}
          state={m.status === "paid" ? "paid" : m.status === "rejected" ? "void" : "committed"}
        />
      ) : (
        <Empty title="No split set for this milestone yet" />
      )}
    </Card>
  );
}

/* ───────────────────────── funder panel ───────────────────────── */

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
      ? "Pay out approved milestones before cancelling."
      : grant.submittedCount > 0
        ? "You can't cancel while submitted work is waiting for review."
        : now < grant.resubmitDeadline
          ? `The project can resubmit until ${new Date(grant.resubmitDeadline * 1000).toLocaleString()}.`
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
    <Card className="rounded-[28px] !bg-ink p-6 text-on-ink">
      <div className="mb-1 flex items-center gap-2.5">
        <span className="grid size-9 place-items-center rounded-xl bg-white/10 text-mint">
          <Lock className="size-4" />
        </span>
        <h3 className="text-[16px] font-semibold tracking-tight">Your funding</h3>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-4">
        <div>
          <div className="text-[12px] text-white/50">In escrow</div>
          <div className="tabular text-[22px] font-semibold">{usd(ledger)}</div>
        </div>
        <div>
          <div className="text-[12px] text-white/50">You can withdraw</div>
          <div className="tabular text-[22px] font-semibold text-mint">{usd(withdrawable)}</div>
        </div>
      </div>

      {grant.status === "draft" && (
        <>
          <p className="mt-4 text-[14px] leading-relaxed text-white/65">Depositing locks the milestones and who gets paid.</p>
          <Button
            className="mt-4 w-full bg-mint text-ink hover:bg-mint/85"
            size="lg"
            loading={busy === "fund"}
            disabled={grant.configuredCount !== grant.milestoneCount || (bal !== undefined && bal < toDeposit)}
            onClick={() => act("fund", "Funding grant…", async () => client.send([await client.depositIx(grant.address, grant.mint, toDeposit, grant.configNonce)]))}
          >
            <Lock className="size-4" /> Deposit {usd(toDeposit)} USDC
          </Button>
          {bal !== undefined && bal < toDeposit && <p className="mt-2 text-[13px] text-[#ffc46b]">Your wallet holds {usd(bal)} USDC.</p>}
        </>
      )}

      <div className="mt-5 space-y-2">
        {grant.status !== "draft" && (
          <Button
            className="w-full bg-white text-ink ring-0 hover:bg-white/90"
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
            className="w-full text-white/70 hover:bg-white/10 hover:text-white"
            variant="ghost"
            onClick={() => setConfirmCancel(true)}
            disabled={!!cancelBlocked}
            title={cancelBlocked ?? undefined}
          >
            <Ban className="size-4" /> Cancel grant
          </Button>
        )}
      </div>
      {cancelBlocked && (grant.status === "active" || grant.status === "draft") && (
        <p className="mt-2 text-center text-[12px] leading-relaxed text-white/45">{cancelBlocked}</p>
      )}

      <Modal open={confirmCancel} onClose={() => setConfirmCancel(false)} title="Cancel this grant?">
        <p className="text-[15px] leading-relaxed text-fg-2">
          No more work can be submitted or approved. Milestones already paid stay paid. You can then withdraw the remaining <b className="text-fg">{usd(ledger)} USDC</b>. This can&apos;t be undone.
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmCancel(false)}>Keep grant</Button>
          <Button
            variant="danger"
            loading={busy === "cancel"}
            onClick={async () => {
              const r = await act("cancel", "Cancelling grant…", async () => client.send([await client.cancelIx(grant.address)]));
              if (r) setConfirmCancel(false);
            }}
          >
            <CheckCircle2 className="size-4" /> Yes, cancel
          </Button>
        </div>
      </Modal>
    </Card>
  );
}
