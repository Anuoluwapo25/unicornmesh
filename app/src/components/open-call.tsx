"use client";

import { useQuery } from "@tanstack/react-query";
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { ArrowUpRight, Check, Copy, GitBranch, Megaphone, Plus, Split, Trash2, Zap } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { isOpenCall, type GrantView, type MilestoneView, type RecipientInput } from "@unicornmesh/sdk";

import { useClient, useRefresh } from "@/lib/data";
import { repoName, short, timeAgo, usd } from "@/lib/format";
import { runTx } from "@/lib/tx";
import { useRoles } from "./milestone";
import { Badge, Button, Card, CardHeader, Empty, Field, Input, Textarea } from "./ui";
import { WalletButton } from "./wallet-button";

/**
 * Everything around a grant that is not yet live:
 * - open call: applications, applying, and the funder selecting a winner
 * - after selection: the winning project names its dependencies (the split)
 * - ready or active: a link to fund the grant over x402
 */
export function OpenCallPanel({ grant, milestones }: { grant: GrantView; milestones: (MilestoneView & { distribution?: unknown })[] }) {
  const open = isOpenCall(grant);
  const needsSplit = grant.status === "draft" && !open && grant.configuredCount < grant.milestoneCount;
  const fundable = (grant.status === "draft" && !open && grant.milestoneCount > 0 && grant.configuredCount === grant.milestoneCount) || grant.status === "active";
  const hasApplications = useApplications(grant).data?.length;
  return (
    <>
      {(open || hasApplications) && <Applications grant={grant} />}
      {needsSplit && <SplitForm grant={grant} milestones={milestones} />}
      {fundable && <X402Funding grant={grant} />}
    </>
  );
}

function useApplications(grant: GrantView) {
  const client = useClient();
  return useQuery({
    queryKey: ["applications", grant.address.toBase58()],
    queryFn: () => client.fetchApplications(grant.address),
    refetchInterval: 20_000,
  });
}

function Applications({ grant }: { grant: GrantView }) {
  const client = useClient();
  const refresh = useRefresh();
  const { me, isFunder } = useRoles(grant);
  const apps = useApplications(grant);
  const open = isOpenCall(grant);
  const mine = me && apps.data?.find((a) => a.applicant.equals(me));
  const [repo, setRepo] = useState("");
  const [pitch, setPitch] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const apply = async () => {
    setBusy("apply");
    const ok = await runTx("Sending your application…", async () => client.send([await client.applyIx(grant.address, { repoUrl: repo.trim(), pitch: pitch.trim() })]));
    setBusy(null);
    if (ok) {
      setRepo("");
      setPitch("");
      apps.refetch();
    }
  };
  const select = async (applicant: PublicKey) => {
    setBusy(applicant.toBase58());
    const ok = await runTx("Selecting this project…", async () => client.send([await client.selectApplicantIx(grant.address, applicant)]));
    setBusy(null);
    if (ok) {
      apps.refetch();
      refresh();
    }
  };

  return (
    <Card>
      <CardHeader
        icon={<Megaphone className="size-4" />}
        title={open ? "Open call: projects apply, the funder picks one" : "Applications"}
        hint={open ? `${apps.data?.length ?? 0} application${apps.data?.length === 1 ? "" : "s"} so far. The selected project names its dependencies, then the grant is funded.` : "This grant was an open call. The selected project is now the grant's project."}
        action={open ? <Badge tone="warn" dot>Taking applications</Badge> : undefined}
      />
      {apps.data?.length ? (
        <ul className="divide-y divide-line">
          {apps.data.map((a) => (
            <li key={a.address.toBase58()} className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {a.repoUrl ? (
                    <a href={a.repoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-[14.5px] font-semibold text-fg hover:underline underline-offset-4">
                      <GitBranch className="size-4" /> {repoName(a.repoUrl)} <ArrowUpRight className="size-3.5" />
                    </a>
                  ) : (
                    <span className="text-[14.5px] font-semibold text-fg">{short(a.applicant)}</span>
                  )}
                  {a.status === "selected" && (
                    <Badge tone="accent" dot>
                      Selected
                    </Badge>
                  )}
                  {me && a.applicant.equals(me) && <Badge tone="violet">You</Badge>}
                </div>
                <p className="mt-1.5 text-[14.5px] leading-relaxed text-fg-2">{a.pitch}</p>
                <div className="mt-1 text-[12.5px] text-fg-3">
                  {short(a.applicant)} · applied {timeAgo(a.createdAt)}
                </div>
              </div>
              {open && isFunder && (
                <Button size="sm" variant="accent" loading={busy === a.applicant.toBase58()} onClick={() => select(a.applicant)}>
                  <Check className="size-4" /> Select
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Empty icon={<Megaphone className="size-5" />} title="No applications yet" body="Share this page with projects that could do the work." />
      )}

      {open && !isFunder && !mine && (
        <div className="space-y-4 border-t border-line px-6 py-5">
          <div className="text-[15px] font-semibold text-fg">Apply with your project</div>
          {!me ? (
            <WalletButton />
          ) : (
            <>
              <Field label="Repository">
                <Input placeholder="https://github.com/you/project" value={repo} onChange={(e) => setRepo(e.target.value)} maxLength={128} />
              </Field>
              <Field label="Why you?" hint="Keep it concrete: what you've shipped, how you'll do the work.">
                <Textarea rows={3} placeholder="We already index 2M accounts a day…" value={pitch} onChange={(e) => setPitch(e.target.value)} maxLength={280} />
              </Field>
              <Button variant="accent" loading={busy === "apply"} disabled={!pitch.trim() || !/^https?:\/\//.test(repo.trim())} onClick={apply}>
                Apply
              </Button>
              <p className="text-[12.5px] text-fg-3">If selected, this wallet ({short(me)}) becomes the grant&apos;s project and receives the project&apos;s share.</p>
            </>
          )}
        </div>
      )}
    </Card>
  );
}

function SplitForm({ grant, milestones }: { grant: GrantView; milestones: MilestoneView[] }) {
  const client = useClient();
  const refresh = useRefresh();
  const { isFunder, isProject } = useRoles(grant);
  const [deps, setDeps] = useState<{ label: string; wallet: string; pct: string }[]>([]);
  const [busy, setBusy] = useState(false);
  if (!isFunder && !isProject) return null;

  const depBps = deps.map((d) => Math.round(Number(d.pct || 0) * 100));
  const projectBps = 10_000 - depBps.reduce((a, b) => a + b, 0);
  const validWallets = deps.every((d) => {
    try {
      new PublicKey(d.wallet);
      return true;
    } catch {
      return false;
    }
  });
  const ok = projectBps > 0 && depBps.every((b) => b > 0) && validWallets && deps.every((d) => d.label.trim());

  const save = async () => {
    const recipients: RecipientInput[] = [
      { wallet: grant.project, bps: projectBps, role: "project", label: "Project team", repoUrl: grant.repoUrl },
      ...deps.map((d, i) => ({ wallet: new PublicKey(d.wallet), bps: depBps[i], role: "dependency" as const, label: d.label.trim() })),
    ];
    setBusy(true);
    const done = await runTx("Saving the payment split…", async () => {
      const ixs: TransactionInstruction[] = [];
      for (const m of milestones) ixs.push(await client.registerDistributionIx(grant.address, m.address, recipients));
      return client.send(ixs);
    });
    setBusy(false);
    if (done) refresh();
  };

  return (
    <Card>
      <CardHeader
        icon={<Split className="size-4" />}
        title={isProject ? "Name the code you depend on" : "Set the payment split"}
        hint="Every payment is shared between the project and its dependencies. This applies to each milestone and is locked when the grant is funded."
      />
      <div className="space-y-3 px-6 pb-6 pt-2">
        <div className="flex items-center justify-between rounded-2xl bg-elev-2 px-4 py-3 text-[14px]">
          <span className="font-medium text-fg">Project team · {short(grant.project)}</span>
          <span className={projectBps > 0 ? "tabular font-semibold text-fg" : "tabular font-semibold text-danger"}>{(projectBps / 100).toFixed(projectBps % 100 ? 2 : 0)}%</span>
        </div>
        {deps.map((d, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1.4fr_90px_auto]">
            <Input placeholder="Library name" value={d.label} onChange={(e) => setDeps(deps.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} maxLength={32} />
            <Input placeholder="Maintainer's Solana wallet" value={d.wallet} onChange={(e) => setDeps(deps.map((x, j) => (j === i ? { ...x, wallet: e.target.value.trim() } : x)))} />
            <Input placeholder="%" inputMode="decimal" value={d.pct} onChange={(e) => setDeps(deps.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)))} />
            <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => setDeps(deps.filter((_, j) => j !== i))}>
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2 pt-1">
          {deps.length < 7 && (
            <Button size="sm" variant="outline" onClick={() => setDeps([...deps, { label: "", wallet: "", pct: "" }])}>
              <Plus className="size-4" /> Add a dependency
            </Button>
          )}
          <Button size="sm" variant="accent" loading={busy} disabled={!ok} onClick={save}>
            Save split for {milestones.length} milestone{milestones.length === 1 ? "" : "s"}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function X402Funding({ grant }: { grant: GrantView }) {
  const [copied, setCopied] = useState(false);
  const due = grant.status === "draft" ? grant.totalAllocated - grant.totalDeposited : 0n;
  const url = typeof window !== "undefined" ? `${window.location.origin}/api/grants/${grant.address.toBase58()}/x402${grant.status === "active" ? "?amount=10" : ""}` : "";
  return (
    <Card>
      <CardHeader
        icon={<Zap className="size-4" />}
        title="Fund it with one HTTP call (x402)"
        hint={
          grant.status === "draft"
            ? `Any x402 client, such as a DAO's script or an AI agent, can pay the ${usd(due)} USDC this grant needs. The money waits in the grant's own escrow and goes live with the split locked.`
            : "Top up this grant from any x402 client. Money goes to the grant's escrow and is only paid out on approved milestones."
        }
      />
      <div className="flex flex-wrap items-center gap-2 px-6 pb-6 pt-1">
        <code className="min-w-0 flex-1 truncate rounded-xl bg-elev-2 px-3 py-2.5 font-mono text-[12.5px] text-fg-2">GET {url}</code>
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            navigator.clipboard.writeText(url).then(() => {
              setCopied(true);
              toast.success("Copied");
              setTimeout(() => setCopied(false), 1200);
            })
          }
        >
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />} Copy
        </Button>
      </div>
    </Card>
  );
}
