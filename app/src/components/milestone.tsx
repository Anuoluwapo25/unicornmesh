"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { CheckCircle2, ChevronDown, ExternalLink, FileCheck2, GitPullRequest, Link2, MessageSquareWarning, Plus, Send, Trash2, XCircle } from "lucide-react";
import { useState } from "react";
import { PublicKey } from "@solana/web3.js";
import type { GrantView } from "@unicornmesh/sdk";
import type { GrantBundle } from "@/lib/data";
import { useClient, useCreationSignature, useRefresh } from "@/lib/data";
import { canonicalEvidence, packLinks, sha256, toHex, unpackLinks } from "@/lib/evidence";
import { colorFor, short, timeAgo, usd } from "@/lib/format";
import { runTx } from "@/lib/tx";
import { useNow } from "@/lib/use-now";
import { logActivity, saveEvidence } from "@/lib/supabase";
import { SplitList } from "./flow";
import { MilestoneStatusBadge } from "./status";
import { Badge, Button, Counter, Field, Input, Modal, Textarea, TxLink, cx } from "./ui";

export type MilestoneRow = GrantBundle["milestones"][number];

export function useRoles(grant: GrantView) {
  let { publicKey } = useWallet();
  // TEMP-PREVIEW-START
  if (typeof window !== "undefined") { const as = new URLSearchParams(window.location.search).get("as"); if (as) publicKey = new PublicKey(as); }
  // TEMP-PREVIEW-END
  return {
    me: publicKey,
    isFunder: !!publicKey && grant.authority.equals(publicKey),
    isApprover: !!publicKey && grant.approver.equals(publicKey),
    isProject: !!publicKey && grant.project.equals(publicKey),
  };
}

export function EvidenceBlock({ m }: { m: MilestoneRow }) {
  if (!m.submissionCount) return null;
  const links = unpackLinks(m.evidenceUri);
  return (
    <div className="rounded-2xl bg-elev-2 p-5">
      <div className="mb-3 flex items-center justify-between gap-2 text-[13px] text-fg-3">
        <span className="flex items-center gap-2 font-medium text-fg">
          <FileCheck2 className="size-4 text-fg-2" />
          Submitted work
          <span className="font-normal text-fg-3">· {m.submissionCount > 1 ? `attempt ${m.submissionCount} · ` : ""}{timeAgo(m.submittedAt)}</span>
        </span>
        <span className="hidden font-mono sm:inline" title={toHex(m.evidenceHash)}>sha256 {toHex(m.evidenceHash).slice(0, 10)}…</span>
      </div>
      {m.evidenceNote && <p className="text-[15px] leading-relaxed text-fg-2">{m.evidenceNote}</p>}
      {links.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {links.map((l) => (
            <a
              key={l}
              href={l}
              target="_blank"
              rel="noreferrer"
              className="inline-flex max-w-full items-center gap-2 truncate rounded-full bg-elev px-3.5 py-2 font-mono text-[12px] text-fg-2 ring-1 ring-line-2 transition hover:text-fg hover:ring-fg-3"
            >
              {/\/pull\//.test(l) ? <GitPullRequest className="size-3.5 shrink-0 text-violet" /> : <Link2 className="size-3.5 shrink-0 text-sky" />}
              <span className="truncate">{l.replace(/^https?:\/\/(www\.)?github\.com\//, "")}</span>
              <ExternalLink className="size-3 shrink-0" />
            </a>
          ))}
        </div>
      )}
      {m.reviewNote && (
        <div className="mt-4 flex gap-2 border-t border-line pt-4 text-[14px] text-fg-2">
          <MessageSquareWarning className="mt-0.5 size-3.5 shrink-0 text-fg-3" />
          <span>
            <span className="text-fg-3">Reviewer: </span>
            {m.reviewNote}
          </span>
        </div>
      )}
    </div>
  );
}

export function SubmitEvidenceButton({ grant, m, inverted }: { grant: GrantView; m: MilestoneRow; inverted?: boolean }) {
  const client = useClient();
  const refresh = useRefresh();
  const [open, setOpen] = useState(false);
  const [links, setLinks] = useState<string[]>(unpackLinks(m.evidenceUri).length ? unpackLinks(m.evidenceUri) : [""]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const clean = links.map((l) => l.trim()).filter(Boolean);
  const packed = packLinks(clean);
  const tooLong = new TextEncoder().encode(packed).length > 200;
  const bad = clean.some((l) => !/^https?:\/\//.test(l));

  async function submit() {
    setBusy(true);
    const doc = { links: clean, note: note.trim(), submittedAt: new Date().toISOString() };
    const hash = await sha256(canonicalEvidence(doc));
    const sig = await runTx("Submitting milestone evidence…", async () => {
      const s = await client.send([await client.submitMilestoneIx(grant.address, m.address, packed, doc.note, hash)]);
      saveEvidence({
        milestone: m.address.toBase58(),
        grant: grant.address.toBase58(),
        links: clean,
        note: doc.note,
        evidence_hash: toHex(hash),
        submitted_by: client.wallet.toBase58(),
      });
      logActivity({ kind: "submit", grant: grant.address.toBase58(), milestone: m.address.toBase58(), actor: client.wallet.toBase58(), signature: s[0] });
      return s;
    });
    setBusy(false);
    if (sig) {
      setOpen(false);
      refresh();
    }
  }

  return (
    <>
      <Button variant={inverted ? "secondary" : "primary"} className={inverted ? "bg-white text-ink ring-0 hover:bg-white/90" : undefined} onClick={() => setOpen(true)}>
        <Send className="size-4" /> {m.status === "changesRequested" ? "Resubmit work" : "Submit my work"}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Submit evidence · ${m.title}`} wide>
        <div className="space-y-5">
          {m.description && (
            <div className="rounded-xl bg-fg/[0.02] p-3 text-[13px] text-fg-2 ring-1 ring-line">
              <div className="mb-1 text-[11px] text-fg-3">Acceptance criteria</div>
              {m.description}
            </div>
          )}
          <Field label="GitHub pull requests or releases" error={tooLong ? "Links exceed 200 bytes on-chain. Remove one or use shorter URLs." : bad ? "Links must start with https://" : null}>
            <div className="space-y-2">
              {links.map((l, i) => (
                <div key={i} className="flex gap-2">
                  <Input
                    value={l}
                    onChange={(e) => setLinks((x) => x.map((v, j) => (j === i ? e.target.value : v)))}
                    placeholder="https://github.com/org/repo/pull/123"
                    className="font-mono text-xs"
                  />
                  {links.length > 1 && (
                    <button onClick={() => setLinks((x) => x.filter((_, j) => j !== i))} className="px-1 text-fg-3 hover:text-danger" aria-label="Remove link">
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
              ))}
              <Button size="sm" variant="ghost" onClick={() => setLinks((x) => [...x, ""])}>
                <Plus className="size-3.5" /> Add link
              </Button>
            </div>
          </Field>
          <Field label="What was completed" right={<Counter value={note} max={280} />}>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Summarise the work, how it meets the acceptance criteria, and how to verify it." />
          </Field>
          <p className="text-xs leading-relaxed text-fg-3">
            The links and summary are written to the milestone account, along with a SHA-256 hash of the full evidence document so it can be verified later.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={submit} loading={busy} disabled={!clean.length || tooLong || bad || new TextEncoder().encode(note).length > 280}>
              Submit for approval
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

export function ReviewActions({ grant, m, layout = "row", inverted }: { grant: GrantView; m: MilestoneRow; layout?: "row" | "stack"; inverted?: boolean }) {
  const client = useClient();
  const refresh = useRefresh();
  const [mode, setMode] = useState<null | "approve" | "changes" | "reject">(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function go() {
    if (!mode) return;
    setBusy(true);
    const label = mode === "approve" ? "Approving and distributing…" : mode === "changes" ? "Requesting more evidence…" : "Rejecting milestone…";
    const sigs = await runTx(label, async () => {
      const s =
        mode === "approve"
          ? await client.approveAndRelease(grant.address, m.address, note.trim())
          : await client.send([await client.reviewIx(mode, grant.address, m.address, note.trim())]);
      logActivity({ kind: mode, grant: grant.address.toBase58(), milestone: m.address.toBase58(), actor: client.wallet.toBase58(), signature: s[s.length - 1] });
      return s;
    });
    setBusy(false);
    if (sigs) {
      setMode(null);
      setNote("");
      refresh();
    }
  }

  return (
    <>
      <div className={cx("flex gap-2", layout === "stack" ? "flex-col" : "flex-wrap")}>
        <Button variant="accent" onClick={() => setMode("approve")}>
          <CheckCircle2 className="size-4" /> Approve & pay
        </Button>
        <Button variant="secondary" className={inverted ? "bg-white/10 text-white ring-white/20 hover:bg-white/15" : undefined} onClick={() => setMode("changes")}>
          <MessageSquareWarning className="size-4" /> Ask for more
        </Button>
        <Button variant="ghost" className={inverted ? "text-white/70 hover:bg-white/10 hover:text-white" : "text-danger hover:bg-danger/10 hover:text-danger"} onClick={() => setMode("reject")}>
          <XCircle className="size-4" /> Reject
        </Button>
      </div>
      <Modal
        open={!!mode}
        onClose={() => setMode(null)}
        title={mode === "approve" ? "Approve and distribute" : mode === "changes" ? "Request more evidence" : "Reject milestone"}
        wide={mode === "approve"}
      >
        <div className="space-y-5">
          {mode === "approve" && m.distribution && (
            <>
              <p className="text-[13px] leading-relaxed text-fg-2">
                Approving <b className="text-fg">{m.title}</b> releases <b className="text-fg">{usd(m.amount)} USDC</b> from escrow right away, split exactly as agreed:
              </p>
              <div className="rounded-xl bg-fg/[0.02] p-4 ring-1 ring-line">
                <SplitList amount={m.amount} recipients={m.distribution.recipients} />
              </div>
            </>
          )}
          {mode === "reject" && (
            <p className="text-[13px] leading-relaxed text-fg-2">
              Rejection is final for this milestone. No funds are released; its {usd(m.amount)} USDC becomes withdrawable by the funder once the grant completes or is cancelled.
            </p>
          )}
          {mode === "changes" && (
            <p className="text-[13px] leading-relaxed text-fg-2">The project will be able to resubmit evidence. No funds move.</p>
          )}
          <Field label={mode === "approve" ? "Note (optional)" : "Note to the project"} right={<Counter value={note} max={140} />}>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} className="min-h-[72px]" placeholder={mode === "changes" ? "What else do you need to see?" : ""} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setMode(null)}>Cancel</Button>
            <Button variant={mode === "reject" ? "danger" : "primary"} onClick={go} loading={busy} disabled={new TextEncoder().encode(note).length > 140}>
              {mode === "approve" ? `Approve & pay ${usd(m.amount)} USDC` : mode === "changes" ? "Send request" : "Reject milestone"}
            </Button>
          </div>
          <p className="text-[11px] leading-relaxed text-fg-3">Only the grant&apos;s approver can do this. Your wallet will show the exact instructions before anything is sent.</p>
        </div>
      </Modal>
    </>
  );
}

/** Approved-but-unpaid milestones can be released by anyone (the split is already fixed). */
export function ReleaseButton({ grant, m }: { grant: GrantView; m: MilestoneRow }) {
  const client = useClient();
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="accent"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        const s = await runTx("Releasing milestone funds…", () => client.release(grant.address, m.address));
        setBusy(false);
        if (s) refresh();
      }}
    >
      <Send className="size-4" /> Pay out {usd(m.amount)} USDC
    </Button>
  );
}

/** Once the approver misses the review window, anyone can approve and pay out. */
export function AutoApproveButton({ grant, m }: { grant: GrantView; m: MilestoneRow }) {
  const client = useClient();
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="accent"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        const s = await runTx("Auto-approving and paying out…", () => client.autoApproveAndRelease(grant.address, m.address));
        setBusy(false);
        if (s) refresh();
      }}
    >
      <CheckCircle2 className="size-4" /> Approve & pay {usd(m.amount)} USDC
    </Button>
  );
}

export function PaymentReceipt({ m }: { m: MilestoneRow }) {
  const { data: sig } = useCreationSignature(m.record?.address);
  if (!m.record) return null;
  const r = m.record;
  return (
    <div className="rounded-2xl bg-accent-soft p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[15px] font-semibold text-accent-fg">
          <CheckCircle2 className="size-5" /> {usd(r.total)} USDC paid out
          <span className="text-[13px] font-normal text-fg-3">· {timeAgo(r.executedAt)}</span>
        </div>
        {sig && <TxLink sig={sig} />}
      </div>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {r.recipients.map((w, i) => (
          <div key={w.toBase58()} className="flex items-center justify-between gap-2 rounded-xl bg-elev px-4 py-3 text-[14px]">
            <span className="flex min-w-0 items-center gap-2">
              <span className="size-2 shrink-0 rounded-full" style={{ background: colorFor(i) }} />
              <span className="truncate text-fg">{m.distribution?.recipients[i]?.label ?? short(w)}</span>
            </span>
            <span className="tabular font-medium">{usd(r.amounts[i])}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const STAGES = ["In progress", "Submitted", "Approved", "Paid"];

function stageOf(m: MilestoneRow): { idx: number; failed?: boolean } {
  switch (m.status) {
    case "pending":
    case "changesRequested":
      return { idx: 0 };
    case "submitted":
      return { idx: 1 };
    case "approved":
      return { idx: 2 };
    case "paid":
      return { idx: 3 };
    case "rejected":
      return { idx: 2, failed: true };
  }
}

/** Four-step tracker: In progress → Submitted → Approved → Paid. */
export function StageTracker({ m, funded }: { m: MilestoneRow; funded: boolean }) {
  const { idx, failed } = stageOf(m);
  return (
    <ol className="grid grid-cols-4 gap-2">
      {STAGES.map((label, i) => {
        const done = funded && (i < idx || (i === idx && m.status === "paid"));
        const current = funded && i === idx && m.status !== "paid";
        const bad = failed && i === idx;
        return (
          <li key={label} className="min-w-0">
            <div
              className={cx(
                "h-1.5 rounded-full transition-colors duration-500",
                bad ? "bg-danger" : done ? "bg-accent" : current ? "bg-fg" : "bg-fg/[0.08]",
              )}
            />
            <div
              className={cx(
                "mt-2 truncate text-[12px] font-medium",
                bad ? "text-danger" : done ? "text-accent-fg" : current ? "text-fg" : "text-fg-3",
              )}
            >
              {bad ? "Rejected" : label}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function fmtDuration(secs: number) {
  const s = Math.max(0, Math.floor(secs));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(1, m)}m`;
}

/** Coloured call-out that tells the viewer what is happening and what they can do. */
function Callout({ tone, title, body, children }: { tone: "action" | "wait" | "done" | "bad" | "info"; title: string; body?: React.ReactNode; children?: React.ReactNode }) {
  const styles = {
    action: "bg-ink text-on-ink ring-1 ring-line [&_.co-body]:text-white/70",
    wait: "bg-warn/[0.08] text-fg [&_.co-body]:text-fg-2",
    done: "bg-accent-soft text-fg [&_.co-body]:text-fg-2",
    bad: "bg-danger/[0.07] text-fg [&_.co-body]:text-fg-2",
    info: "bg-elev-2 text-fg [&_.co-body]:text-fg-2",
  }[tone];
  return (
    <div className={cx("flex flex-col gap-4 rounded-2xl p-5 sm:flex-row sm:items-center sm:justify-between", styles)}>
      <div className="min-w-0">
        <div className="text-[15px] font-semibold">{title}</div>
        {body && <div className="co-body mt-1 text-[14px] leading-relaxed">{body}</div>}
      </div>
      {children && <div className="flex shrink-0 flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function MilestoneCard({ grant, m }: { grant: GrantView; m: MilestoneRow }) {
  const { isApprover, isProject, me } = useRoles(grant);
  const active = grant.status === "active";
  const funded = grant.status !== "draft";
  const canSubmit = isProject && active && (m.status === "pending" || m.status === "changesRequested");
  const canReview = isApprover && active && m.status === "submitted";
  const canRelease = !!me && active && m.status === "approved";
  const now = useNow();
  const reviewDeadline = m.submittedAt + grant.reviewWindowSecs;
  const reviewOverdue = m.status === "submitted" && now >= reviewDeadline;
  const canAutoApprove = !!me && active && reviewOverdue;
  const [open, setOpen] = useState(m.status !== "paid" && m.status !== "rejected");
  const autoApproved = m.status === "paid" && m.approver.equals(PublicKey.default);

  // One call-out per state, written for the person looking at it.
  let callout: React.ReactNode = null;
  if (!funded) {
    callout = <Callout tone="info" title="Waiting for funding" body="Work can be submitted once the funder deposits the grant." />;
  } else if (m.status === "pending" || m.status === "changesRequested") {
    const changes = m.status === "changesRequested";
    callout = canSubmit ? (
      <Callout
        tone="action"
        title={changes ? "The funder asked for more evidence" : "Ready when you are"}
        body={changes ? "Update your links and summary, then resubmit." : "Finished this milestone? Share your pull requests or release so the funder can review it."}
      >
        <SubmitEvidenceButton grant={grant} m={m} inverted />
      </Callout>
    ) : (
      <Callout tone="info" title={changes ? "Changes requested" : "Work in progress"} body={changes ? "The project is updating its evidence." : "The project hasn't submitted this milestone yet."} />
    );
  } else if (m.status === "submitted") {
    callout = canReview ? (
      <Callout tone="action" title="This work is waiting for your review" body={reviewOverdue ? "The review window has passed." : `Please review within ${fmtDuration(reviewDeadline - now)}.`}>
        <ReviewActions grant={grant} m={m} inverted />
      </Callout>
    ) : canAutoApprove ? (
      <Callout tone="wait" title="The review window has passed" body="The approver didn't respond in time, so anyone can now approve this work and pay everyone.">
        <AutoApproveButton grant={grant} m={m} />
      </Callout>
    ) : (
      <Callout tone="wait" title="Under review" body={`The approver has ${fmtDuration(reviewDeadline - now)} left to review this work.`} />
    );
  } else if (m.status === "approved") {
    callout = (
      <Callout tone="wait" title="Approved, payment pending" body="Anyone can trigger the payment. The split is already fixed.">
        {canRelease && <ReleaseButton grant={grant} m={m} />}
      </Callout>
    );
  } else if (m.status === "rejected") {
    callout = <Callout tone="bad" title="Rejected" body={m.reviewNote ? `Reviewer: ${m.reviewNote}` : "No payment was made for this milestone."} />;
  }

  return (
    <article id={`m-${m.index}`} className="card scroll-mt-28 overflow-hidden rounded-[28px]">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-start gap-4 p-6 text-left sm:p-7">
        <span
          className={cx(
            "grid size-11 shrink-0 place-items-center rounded-2xl text-[15px] font-semibold",
            m.status === "paid" ? "bg-accent text-on-accent" : m.status === "rejected" ? "bg-danger/10 text-danger" : m.status === "submitted" ? "bg-warn/15 text-warn" : "bg-elev-2 text-fg",
          )}
        >
          {m.status === "paid" ? <CheckCircle2 className="size-5" /> : m.status === "rejected" ? <XCircle className="size-5" /> : m.index + 1}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[12px] font-medium uppercase tracking-[0.1em] text-fg-3">Milestone {m.index + 1}</div>
          <h3 className="mt-1 text-[19px] font-semibold leading-snug tracking-tight">{m.title}</h3>
          {!open && m.status === "paid" && (
            <div className="mt-1 text-[14px] text-accent-fg">Paid {timeAgo(m.paidAt)} to {m.distribution?.recipients.length ?? 0} recipients</div>
          )}
        </div>
        <div className="shrink-0 text-right">
          <div className="tabular text-[24px] font-semibold tracking-tight">{usd(m.amount)}</div>
          <div className="text-[12px] text-fg-3">USDC</div>
        </div>
        <ChevronDown className={cx("mt-3 size-5 shrink-0 text-fg-3 transition", open && "rotate-180")} />
      </button>

      {open && (
        <div className="space-y-6 px-6 pb-7 sm:px-7">
          <StageTracker m={m} funded={funded} />
          {m.description && (
            <div>
              <div className="mb-1.5 text-[13px] font-medium text-fg-3">What counts as done</div>
              <p className="text-[15px] leading-relaxed text-fg-2">{m.description}</p>
            </div>
          )}
          {callout}
          <EvidenceBlock m={m} />
          {m.distribution ? (
            <div>
              <div className="mb-3 text-[13px] font-medium text-fg-3">{m.status === "paid" ? "Who was paid" : "Who gets paid when approved"}</div>
              <SplitList amount={m.amount} recipients={m.distribution.recipients} paid={m.status === "paid"} />
            </div>
          ) : (
            <p className="text-[14px] text-warn">No payment split has been set for this milestone yet.</p>
          )}
          {autoApproved && <Badge tone="warn">Approved automatically after the review window passed</Badge>}
          <PaymentReceipt m={m} />
        </div>
      )}
    </article>
  );
}
