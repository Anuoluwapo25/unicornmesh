"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { CheckCircle2, ExternalLink, FileCheck2, GitPullRequest, Link2, MessageSquareWarning, Plus, Send, Trash2, XCircle } from "lucide-react";
import { useState } from "react";
import { PublicKey } from "@solana/web3.js";
import type { GrantView } from "@grantmesh/sdk";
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
  const { publicKey } = useWallet();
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
    <div className="rounded-xl bg-white/[0.02] p-4 ring-1 ring-line">
      <div className="mb-2.5 flex items-center justify-between gap-2 text-xs text-fg-3">
        <span className="flex items-center gap-1.5">
          <FileCheck2 className="size-3.5" />
          Evidence · submission {m.submissionCount} · {timeAgo(m.submittedAt)}
        </span>
        <span className="hidden font-mono sm:inline" title={toHex(m.evidenceHash)}>sha256 {toHex(m.evidenceHash).slice(0, 10)}…</span>
      </div>
      {m.evidenceNote && <p className="text-[13px] leading-relaxed text-fg-2">{m.evidenceNote}</p>}
      {links.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {links.map((l) => (
            <a
              key={l}
              href={l}
              target="_blank"
              rel="noreferrer"
              className="inline-flex max-w-full items-center gap-1.5 truncate rounded-lg bg-elev-3 px-2.5 py-1.5 font-mono text-[11px] text-fg-2 ring-1 ring-line-2 hover:text-fg"
            >
              {/\/pull\//.test(l) ? <GitPullRequest className="size-3.5 shrink-0 text-violet" /> : <Link2 className="size-3.5 shrink-0 text-sky" />}
              <span className="truncate">{l.replace(/^https?:\/\/(www\.)?github\.com\//, "")}</span>
              <ExternalLink className="size-3 shrink-0" />
            </a>
          ))}
        </div>
      )}
      {m.reviewNote && (
        <div className="mt-3 flex gap-2 border-t border-line pt-3 text-[13px] text-fg-2">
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

export function SubmitEvidenceButton({ grant, m }: { grant: GrantView; m: MilestoneRow }) {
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
      <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
        <Send className="size-3.5" /> {m.status === "changesRequested" ? "Resubmit evidence" : "Submit for approval"}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Submit evidence · ${m.title}`} wide>
        <div className="space-y-5">
          {m.description && (
            <div className="rounded-xl bg-white/[0.02] p-3 text-[13px] text-fg-2 ring-1 ring-line">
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

export function ReviewActions({ grant, m, layout = "row" }: { grant: GrantView; m: MilestoneRow; layout?: "row" | "stack" }) {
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
        <Button variant="primary" size="sm" onClick={() => setMode("approve")}>
          <CheckCircle2 className="size-3.5" /> Approve & distribute
        </Button>
        <Button variant="secondary" size="sm" onClick={() => setMode("changes")}>
          <MessageSquareWarning className="size-3.5" /> Request evidence
        </Button>
        <Button variant="danger" size="sm" onClick={() => setMode("reject")}>
          <XCircle className="size-3.5" /> Reject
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
                Approving <b className="text-fg">{m.title}</b> releases <b className="text-fg">{usd(m.amount)} USDC</b> from the vault in the same transaction, split exactly as committed:
              </p>
              <div className="rounded-xl bg-white/[0.02] p-4 ring-1 ring-line">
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
          <p className="text-[11px] leading-relaxed text-fg-3">Only the grant&apos;s approval authority can sign this. Your wallet will show the exact instructions before anything is sent.</p>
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
      variant="primary"
      size="sm"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        const s = await runTx("Releasing milestone funds…", () => client.release(grant.address, m.address));
        setBusy(false);
        if (s) refresh();
      }}
    >
      <Send className="size-3.5" /> Release {usd(m.amount)} USDC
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
      variant="primary"
      size="sm"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        const s = await runTx("Auto-approving and paying out…", () => client.autoApproveAndRelease(grant.address, m.address));
        setBusy(false);
        if (s) refresh();
      }}
    >
      <CheckCircle2 className="size-3.5" /> Review window passed: approve & pay {usd(m.amount)} USDC
    </Button>
  );
}

export function PaymentReceipt({ m }: { m: MilestoneRow }) {
  const { data: sig } = useCreationSignature(m.record?.address);
  if (!m.record) return null;
  const r = m.record;
  return (
    <div className="rounded-xl bg-accent/[0.05] p-4 ring-1 ring-accent/20">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[13px] font-medium text-accent">
          <CheckCircle2 className="size-4" /> Distributed {usd(r.total)} USDC
          <span className="font-normal text-fg-3">· {timeAgo(r.executedAt)} · slot {r.slot.toLocaleString()}</span>
        </div>
        {sig && <TxLink sig={sig} />}
      </div>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {r.recipients.map((w, i) => (
          <div key={w.toBase58()} className="flex items-center justify-between gap-2 rounded-lg bg-black/20 px-3 py-2 text-xs">
            <span className="flex min-w-0 items-center gap-2">
              <span className="size-1.5 shrink-0 rounded-full" style={{ background: colorFor(i) }} />
              <span className="truncate text-fg-2">{m.distribution?.recipients[i]?.label ?? short(w)}</span>
            </span>
            <span className="tabular font-medium">{usd(r.amounts[i])}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MilestoneCard({ grant, m }: { grant: GrantView; m: MilestoneRow }) {
  const { isApprover, isProject, me } = useRoles(grant);
  const active = grant.status === "active";
  const canSubmit = isProject && active && (m.status === "pending" || m.status === "changesRequested");
  const canReview = isApprover && active && m.status === "submitted";
  const canRelease = !!me && active && m.status === "approved";
  const now = useNow();
  const reviewDeadline = m.submittedAt + grant.reviewWindowSecs;
  const reviewOverdue = m.status === "submitted" && now >= reviewDeadline;
  const canAutoApprove = !!me && active && reviewOverdue;

  return (
    <div id={`m-${m.index}`} className="relative scroll-mt-24 pl-10">
      {/* Timeline node */}
      <div
        className={cx(
          "absolute left-0 top-5 grid size-7 place-items-center rounded-full text-[11px] font-semibold ring-4 ring-bg",
          m.status === "paid" ? "bg-accent text-accent-ink" : m.status === "rejected" ? "bg-danger/20 text-danger" : m.status === "submitted" ? "bg-warn/20 text-warn" : "bg-elev-3 text-fg-2",
        )}
      >
        {m.status === "paid" ? <CheckCircle2 className="size-4" /> : m.index + 1}
      </div>
      <div className="card rounded-2xl">
        <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15px] font-medium tracking-tight">{m.title}</h3>
              <MilestoneStatusBadge status={m.status} />
              {isApprover && m.status === "submitted" && <Badge tone="warn">Needs your review</Badge>}
            </div>
            {m.description && <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-fg-2">{m.description}</p>}
          </div>
          <div className="shrink-0 text-left sm:text-right">
            <div className="tabular text-xl font-semibold">{usd(m.amount)}</div>
            <div className="text-[11px] text-fg-3">USDC escrowed</div>
          </div>
        </div>
        <div className="space-y-4 px-5 pb-5">
          {m.distribution ? (
            <SplitList amount={m.amount} recipients={m.distribution.recipients} paid={m.status === "paid"} />
          ) : (
            <p className="text-xs text-warn">No distribution registered yet. The grant cannot be funded until every milestone has one.</p>
          )}
          <EvidenceBlock m={m} />
          {m.status === "submitted" && !reviewOverdue && (
            <p className="text-xs text-fg-3">
              Review due by {new Date(reviewDeadline * 1000).toLocaleString()}. If it isn&apos;t reviewed by then, anyone can approve and release it.
            </p>
          )}
          {m.status === "paid" && m.approver.equals(PublicKey.default) && (
            <Badge tone="warn">Auto-approved after the review window passed</Badge>
          )}
          <PaymentReceipt m={m} />
          {(canSubmit || canReview || canRelease || canAutoApprove) && (
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
              {canSubmit && <SubmitEvidenceButton grant={grant} m={m} />}
              {canReview && <ReviewActions grant={grant} m={m} />}
              {canRelease && <ReleaseButton grant={grant} m={m} />}
              {canAutoApprove && <AutoApproveButton grant={grant} m={m} />}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
