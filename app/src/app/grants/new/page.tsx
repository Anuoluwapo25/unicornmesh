"use client";

import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  FolderGit2,
  Lock,
  Plus,
  Scale,
  ShieldCheck,
  Trash2,
  Wand2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { percentToBps, splitAmount, toBaseUnits, type Role } from "@grantmesh/sdk";
import { useClient, useProtocol, useRefresh, useUsdcBalance } from "@/lib/data";
import { USDC_MINT } from "@/lib/config";
import { colorFor, pct, repoName, short, usd } from "@/lib/format";
import { runTx } from "@/lib/tx";
import { saveGrantMeta } from "@/lib/supabase";
import { FlowGraph } from "@/components/flow";
import { WalletButton } from "@/components/wallet-button";
import { Address, Badge, Button, Card, CardHeader, Counter, Field, Input, PageHeader, Select, Textarea, cx } from "@/components/ui";

type RecipientDraft = { id: string; label: string; repoUrl: string; wallet: string; role: Role; percent: string };
type MilestoneDraft = { id: string; title: string; description: string; amount: string };

let seq = 0;
const uid = () => `id${++seq}`;
const isKey = (s: string) => {
  try {
    return !!s && new PublicKey(s).toBase58() === s;
  } catch {
    return false;
  }
};
const safeBps = (p: string) => {
  try {
    return percentToBps(p || "0");
  } catch {
    return NaN;
  }
};
const safeAmount = (a: string) => {
  try {
    return toBaseUnits(a || "0");
  } catch {
    return null;
  }
};
const bytes = (s: string) => new TextEncoder().encode(s).length;

const STEPS = ["Project", "Milestones", "Dependencies", "Review & fund"];

const REVIEW_WINDOWS = [
  { label: "2 minutes (demo)", secs: 120 },
  { label: "3 days", secs: 3 * 86_400 },
  { label: "7 days", secs: 7 * 86_400 },
  { label: "14 days", secs: 14 * 86_400 },
];

export default function CreateGrantPage() {
  const router = useRouter();
  const { publicKey } = useWallet();
  const client = useClient();
  const refresh = useRefresh();
  const { data } = useProtocol();
  const { data: usdcBal } = useUsdcBalance(publicKey);

  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [projectWallet, setProjectWallet] = useState("");
  const [approverMode, setApproverMode] = useState<"me" | "other">("me");
  const [approver, setApprover] = useState("");
  const [reviewWindow, setReviewWindow] = useState(REVIEW_WINDOWS[2].secs);
  const [milestones, setMilestones] = useState<MilestoneDraft[]>([{ id: "m0", title: "", description: "", amount: "" }]);
  const [recipients, setRecipients] = useState<RecipientDraft[]>([
    { id: "project", label: "Project team", repoUrl: "", wallet: "", role: "project", percent: "100" },
  ]);
  const [perMilestone, setPerMilestone] = useState(false);
  const [overrides, setOverrides] = useState<Record<string, RecipientDraft[]>>({});
  const [previewIdx, setPreviewIdx] = useState(0);
  const [acknowledged, setAcknowledged] = useState(false);
  const [fundNow, setFundNow] = useState(true);
  const [busy, setBusy] = useState(false);

  const registry = data?.projects ?? [];
  const chosenProject = registry.find((p) => p.owner.toBase58() === projectWallet);

  // Keep the project recipient in sync with the chosen project wallet.
  useEffect(() => {
    const sync = (list: RecipientDraft[]) =>
      list.map((r) =>
        r.id === "project"
          ? { ...r, wallet: projectWallet, label: chosenProject?.name?.slice(0, 32) || r.label, repoUrl: chosenProject?.repoUrl || repoUrl || r.repoUrl }
          : r,
      );
    setRecipients(sync);
    setOverrides((o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, sync(v)])));
  }, [projectWallet, chosenProject, repoUrl]);

  const recipientsFor = (mId: string) => (perMilestone && overrides[mId]) || recipients;

  const totals = useMemo(() => {
    const amounts = milestones.map((m) => safeAmount(m.amount));
    const total = amounts.reduce<bigint>((a, b) => a + (b ?? 0n), 0n);
    return { amounts, total };
  }, [milestones]);

  // ── Validation ──
  const projectErrors = [
    !name.trim() && "Give the grant a name",
    bytes(name) > 64 && "Name is too long",
    bytes(description) > 280 && "Description is too long",
    bytes(repoUrl) > 128 && "Repository URL is too long",
    !isKey(projectWallet) && "Choose a valid project wallet",
    approverMode === "other" && !isKey(approver) && "Enter a valid approver address",
  ].filter(Boolean) as string[];

  const milestoneErrors = [
    milestones.length === 0 && "Add at least one milestone",
    milestones.some((m) => !m.title.trim()) && "Every milestone needs a title",
    milestones.some((m) => bytes(m.title) > 64 || bytes(m.description) > 280) && "A milestone field is too long",
    totals.amounts.some((a) => !a || a <= 0n) && "Every milestone needs an amount above zero",
  ].filter(Boolean) as string[];

  const splitErrors = (list: RecipientDraft[]) => {
    const sum = list.reduce((a, r) => a + safeBps(r.percent), 0);
    const wallets = list.map((r) => r.wallet);
    return [
      list.length > 8 && "At most 8 recipients per milestone",
      list.some((r) => !isKey(r.wallet)) && "Every recipient needs a valid wallet",
      new Set(wallets).size !== wallets.length && "Recipient wallets must be unique",
      list.some((r) => !r.label.trim() || bytes(r.label) > 32) && "Every recipient needs a label (max 32 bytes)",
      list.some((r) => bytes(r.repoUrl) > 128) && "A repository URL is too long",
      list.some((r) => !(safeBps(r.percent) > 0)) && "Each share must be above 0% (max 2 decimals)",
      sum !== 10_000 && `Shares add up to ${pct(isNaN(sum) ? 0 : sum)}, they must total 100%`,
    ].filter(Boolean) as string[];
  };
  const allSplitErrors = perMilestone
    ? milestones.flatMap((m, i) => splitErrors(recipientsFor(m.id)).map((e) => `Milestone ${i + 1}: ${e}`))
    : splitErrors(recipients);

  const stepErrors = [projectErrors, milestoneErrors, allSplitErrors, []][step];
  const canNext = stepErrors.length === 0;
  const insufficient = fundNow && usdcBal !== undefined && usdcBal < totals.total;

  // ── Recipient editing ──
  const editList = (mId: string | null, fn: (l: RecipientDraft[]) => RecipientDraft[]) => {
    if (mId && perMilestone) setOverrides((o) => ({ ...o, [mId]: fn(o[mId] ?? recipients) }));
    else setRecipients(fn);
  };

  const balance = (mId: string | null) =>
    editList(mId, (l) => {
      const others = l.filter((r) => r.id !== "project").reduce((a, r) => a + (safeBps(r.percent) || 0), 0);
      const rest = Math.max(0, 10_000 - others);
      return l.map((r) => (r.id === "project" ? { ...r, percent: (rest / 100).toString() } : r));
    });

  const loadDemo = () => {
    setName("Solana indexer: milestone grant");
    setDescription("Funding the next two releases of an open-source Solana indexer, plus the upstream libraries it depends on.");
    setMilestones([
      { id: uid(), title: "Milestone 1: Indexer v1", description: "Ship the account indexer with a public API.", amount: "400" },
      { id: uid(), title: "Milestone 2: Docs and SDK", description: "Publish docs and a TypeScript SDK.", amount: "600" },
    ]);
    setRecipients((l) => {
      const proj = l.find((r) => r.id === "project")!;
      const deps = registry.filter((p) => p.owner.toBase58() !== projectWallet).slice(0, 2);
      return [
        { ...proj, percent: "60" },
        { id: uid(), label: deps[0]?.name.slice(0, 32) ?? "Dependency A", repoUrl: deps[0]?.repoUrl ?? "", wallet: deps[0]?.owner.toBase58() ?? "", role: "dependency", percent: "25" },
        { id: uid(), label: deps[1]?.name.slice(0, 32) ?? "Dependency B", repoUrl: deps[1]?.repoUrl ?? "", wallet: deps[1]?.owner.toBase58() ?? "", role: "dependency", percent: "15" },
      ];
    });
  };

  async function submit() {
    if (!publicKey || !USDC_MINT) return;
    const mint = USDC_MINT;
    setBusy(true);
    let created: string | null = null;
    const res = await runTx(fundNow ? "Creating and funding grant…" : "Creating draft grant…", async () => {
      const out = await client.createFundedGrant({
        name: name.trim(),
        description: description.trim(),
        repoUrl: repoUrl.trim(),
        project: new PublicKey(projectWallet),
        approver: approverMode === "other" ? new PublicKey(approver) : null,
        reviewWindowSecs: reviewWindow,
        mint,
        deposit: totals.total,
        fund: fundNow,
        milestones: milestones.map((m) => ({
          title: m.title.trim(),
          description: m.description.trim(),
          amount: toBaseUnits(m.amount),
          recipients: recipientsFor(m.id).map((r) => ({
            wallet: new PublicKey(r.wallet),
            bps: percentToBps(r.percent),
            role: r.role,
            label: r.label.trim(),
            repoUrl: r.repoUrl.trim(),
          })),
        })),
      });
      saveGrantMeta({ grant: out.grant.toBase58(), name, description, repo_url: repoUrl, funder: publicKey.toBase58() });
      created = out.grant.toBase58();
      return out.signatures;
    });
    setBusy(false);
    if (res && created) {
      await refresh();
      router.push(`/grants/${created}`);
    }
  }

  if (!USDC_MINT) {
    return (
      <Card className="p-8 text-sm text-fg-2">
        Set <code className="font-mono text-fg">NEXT_PUBLIC_USDC_MINT</code> in <code className="font-mono text-fg">app/.env.local</code> to create grants.
      </Card>
    );
  }

  const previewM = milestones[Math.min(previewIdx, milestones.length - 1)];
  const previewList = previewM ? recipientsFor(previewM.id) : recipients;
  const previewRecipients = previewList.map((r, i) => ({
    wallet: isKey(r.wallet) ? new PublicKey(r.wallet) : PublicKey.default,
    bps: safeBps(r.percent) || 0,
    role: r.role,
    label: r.label || `Recipient ${i + 1}`,
    repoUrl: r.repoUrl,
  }));

  return (
    <>
      <PageHeader
        eyebrow="Create grant"
        title="New milestone grant"
        body="Define the work, the milestones, and who shares each payout. Everything is committed on-chain before funds move."
        actions={
          <Button variant="ghost" size="sm" onClick={loadDemo}>
            <Wand2 className="size-3.5" /> Fill demo values
          </Button>
        }
      />

      {/* Stepper */}
      <ol className="mb-8 grid grid-cols-4 gap-2">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button
              onClick={() => i < step && setStep(i)}
              className={cx("w-full text-left", i < step ? "cursor-pointer" : "cursor-default")}
            >
              <div className={cx("h-1 rounded-full transition-colors duration-500", i <= step ? "bg-accent" : "bg-white/[0.07]")} />
              <div className="mt-2.5 flex items-center gap-2 text-xs">
                <span
                  className={cx(
                    "grid size-5 place-items-center rounded-full text-[10px] font-semibold",
                    i < step ? "bg-accent text-accent-ink" : i === step ? "bg-white/10 text-fg ring-1 ring-accent/60" : "bg-white/[0.04] text-fg-3",
                  )}
                >
                  {i < step ? <Check className="size-3" /> : i + 1}
                </span>
                <span className={cx("hidden sm:inline", i === step ? "text-fg" : "text-fg-3")}>{s}</span>
              </div>
            </button>
          </li>
        ))}
      </ol>

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-4">
          {step === 0 && (
            <Card className="animate-fade-up">
              <CardHeader title="Grant and funded project" hint="The project wallet submits milestone evidence and receives the project share." />
              <div className="space-y-5 p-5">
                <Field label="Grant name" right={<Counter value={name} max={64} />}>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Anchor IDL tooling: Q1 grant" />
                </Field>
                <Field label="Description" right={<Counter value={description} max={280} />}>
                  <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What will this grant fund, and why does it matter to the ecosystem?" />
                </Field>
                <Field label="Repository URL" hint="GitHub repository of the funded project">
                  <Input value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="https://github.com/org/repo" />
                </Field>

                <div>
                  <div className="mb-2 text-xs font-medium text-fg-2">Funded project</div>
                  {registry.length > 0 && (
                    <div className="mb-3 grid gap-2 sm:grid-cols-2">
                      {registry.slice(0, 6).map((p) => {
                        const sel = p.owner.toBase58() === projectWallet;
                        return (
                          <button
                            key={p.address.toBase58()}
                            onClick={() => {
                              setProjectWallet(p.owner.toBase58());
                              if (!repoUrl) setRepoUrl(p.repoUrl);
                            }}
                            className={cx(
                              "flex items-start gap-3 rounded-xl p-3 text-left ring-1 transition",
                              sel ? "bg-accent/[0.07] ring-accent/50" : "ring-line hover:bg-white/[0.02] hover:ring-line-2",
                            )}
                          >
                            <FolderGit2 className={cx("mt-0.5 size-4 shrink-0", sel ? "text-accent" : "text-fg-3")} />
                            <div className="min-w-0">
                              <div className="truncate text-[13px] font-medium">{p.name}</div>
                              <div className="truncate font-mono text-[11px] text-fg-3">{repoName(p.repoUrl)} · {p.license || "—"}</div>
                            </div>
                            {sel && <Check className="ml-auto size-4 shrink-0 text-accent" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <Field label={registry.length ? "…or paste a project wallet" : "Project wallet"} hint="Projects can register a profile on the Projects page to appear above.">
                    <Input value={projectWallet} onChange={(e) => setProjectWallet(e.target.value.trim())} placeholder="Project's Solana address" className="font-mono" />
                  </Field>
                </div>

                <div>
                  <div className="mb-2 text-xs font-medium text-fg-2">Approval authority</div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(["me", "other"] as const).map((m) => (
                      <button
                        key={m}
                        onClick={() => setApproverMode(m)}
                        className={cx("rounded-xl p-3 text-left ring-1 transition", approverMode === m ? "bg-white/[0.04] ring-accent/50" : "ring-line hover:ring-line-2")}
                      >
                        <div className="text-[13px] font-medium">{m === "me" ? "Me (the funder)" : "Another account"}</div>
                        <div className="mt-0.5 text-xs text-fg-3">{m === "me" ? "Your wallet approves milestones" : "e.g. a reviewer or a Squads multisig"}</div>
                      </button>
                    ))}
                  </div>
                  {approverMode === "other" && (
                    <Input className="mt-2 font-mono" value={approver} onChange={(e) => setApprover(e.target.value.trim())} placeholder="Approver address" />
                  )}
                </div>

                <div>
                  <div className="mb-2 text-xs font-medium text-fg-2">Review window</div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {REVIEW_WINDOWS.map((w) => (
                      <button
                        key={w.secs}
                        onClick={() => setReviewWindow(w.secs)}
                        className={cx("rounded-xl p-3 text-left ring-1 transition", reviewWindow === w.secs ? "bg-white/[0.04] ring-accent/50" : "ring-line hover:ring-line-2")}
                      >
                        <div className="text-[13px] font-medium">{w.label}</div>
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-fg-3">
                    If a submission isn&apos;t reviewed in time, anyone can approve and release it. The project gets the same window to resubmit after you request changes, and you can&apos;t cancel while work is under review.
                  </p>
                </div>
              </div>
            </Card>
          )}

          {step === 1 && (
            <Card className="animate-fade-up">
              <CardHeader
                title="Milestones"
                hint="Each milestone escrows a fixed amount, released only when the approver approves it."
                action={<Badge tone="accent">{usd(totals.total)} USDC total</Badge>}
              />
              <div className="space-y-3 p-5">
                {milestones.map((m, i) => (
                  <div key={m.id} className="rounded-xl bg-elev-2/60 p-4 ring-1 ring-line">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-medium text-fg-3">Milestone {i + 1}</span>
                      {milestones.length > 1 && (
                        <button onClick={() => setMilestones((l) => l.filter((x) => x.id !== m.id))} className="text-fg-3 hover:text-danger" aria-label="Remove milestone">
                          <Trash2 className="size-4" />
                        </button>
                      )}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
                      <Input value={m.title} placeholder="Title, e.g. Ship v1.0" onChange={(e) => setMilestones((l) => l.map((x) => (x.id === m.id ? { ...x, title: e.target.value } : x)))} />
                      <div className="relative">
                        <Input
                          inputMode="decimal"
                          value={m.amount}
                          placeholder="0"
                          className="tabular pr-14 text-right"
                          onChange={(e) => setMilestones((l) => l.map((x) => (x.id === m.id ? { ...x, amount: e.target.value.replace(/[^\d.]/g, "") } : x)))}
                        />
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-fg-3">USDC</span>
                      </div>
                    </div>
                    <Textarea
                      className="mt-3 min-h-[64px]"
                      value={m.description}
                      placeholder="Acceptance criteria: what evidence will prove this is done?"
                      onChange={(e) => setMilestones((l) => l.map((x) => (x.id === m.id ? { ...x, description: e.target.value } : x)))}
                    />
                  </div>
                ))}
                <Button
                  variant="outline"
                  className="w-full border-dashed"
                  disabled={milestones.length >= 16}
                  onClick={() => setMilestones((l) => [...l, { id: uid(), title: "", description: "", amount: "" }])}
                >
                  <Plus className="size-4" /> Add milestone
                </Button>
              </div>
            </Card>
          )}

          {step === 2 && (
            <div className="space-y-4 animate-fade-up">
              <Card className="p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="text-[13px] font-medium">Split each payout with upstream dependencies</div>
                    <p className="mt-0.5 text-xs text-fg-3">Explicit list only. Nothing is paid to dependencies you do not add here.</p>
                  </div>
                  <div className="flex rounded-xl bg-elev-2 p-1 ring-1 ring-line">
                    {[false, true].map((v) => (
                      <button
                        key={String(v)}
                        onClick={() => {
                          setPerMilestone(v);
                          if (v) setOverrides(Object.fromEntries(milestones.map((m) => [m.id, overrides[m.id] ?? recipients.map((r) => ({ ...r }))])));
                        }}
                        className={cx("h-8 rounded-lg px-3 text-xs transition", perMilestone === v ? "bg-elev-3 text-fg ring-1 ring-line-2" : "text-fg-3")}
                      >
                        {v ? "Per milestone" : "Same for all"}
                      </button>
                    ))}
                  </div>
                </div>
              </Card>
              {(perMilestone ? milestones : [null]).map((m, mi) => (
                <RecipientEditor
                  key={m?.id ?? "all"}
                  title={m ? `Milestone ${mi + 1}: ${m.title || "Untitled"}` : "Distribution for every milestone"}
                  list={m ? recipientsFor(m.id) : recipients}
                  errors={splitErrors(m ? recipientsFor(m.id) : recipients)}
                  registry={registry.filter((p) => p.owner.toBase58() !== projectWallet)}
                  onChange={(fn) => editList(m?.id ?? null, fn)}
                  onBalance={() => balance(m?.id ?? null)}
                  onFocus={() => m && setPreviewIdx(mi)}
                />
              ))}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4 animate-fade-up">
              <Card>
                <CardHeader title="Review every recipient" hint="These addresses and percentages become immutable once the grant is funded." icon={<ShieldCheck className="size-4" />} />
                <div className="divide-y divide-line">
                  {milestones.map((m, i) => {
                    const list = recipientsFor(m.id);
                    const amt = totals.amounts[i] ?? 0n;
                    const shares = splitAmount(amt, list.map((r) => ({ bps: safeBps(r.percent), role: r.role })));
                    return (
                      <div key={m.id} className="p-5">
                        <div className="mb-3 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-xs text-fg-3">Milestone {i + 1}</div>
                            <div className="truncate text-sm font-medium">{m.title}</div>
                          </div>
                          <div className="tabular text-right text-sm font-semibold">{usd(amt)} <span className="text-xs font-normal text-fg-3">USDC</span></div>
                        </div>
                        <div className="overflow-hidden rounded-xl ring-1 ring-line">
                          <table className="w-full text-[13px]">
                            <thead className="bg-white/[0.02] text-left text-[11px] text-fg-3">
                              <tr>
                                <th className="px-3 py-2 font-medium">Recipient</th>
                                <th className="hidden px-3 py-2 font-medium sm:table-cell">Wallet</th>
                                <th className="px-3 py-2 text-right font-medium">Share</th>
                                <th className="px-3 py-2 text-right font-medium">Amount</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-line">
                              {list.map((r, j) => (
                                <tr key={r.id}>
                                  <td className="px-3 py-2.5">
                                    <div className="flex items-center gap-2">
                                      <span className="size-2 rounded-full" style={{ background: colorFor(j) }} />
                                      <span className="truncate">{r.label}</span>
                                      <span className="hidden text-[11px] capitalize text-fg-3 md:inline">{r.role}</span>
                                    </div>
                                  </td>
                                  <td className="hidden px-3 py-2.5 sm:table-cell"><Address value={r.wallet} /></td>
                                  <td className="tabular px-3 py-2.5 text-right text-fg-2">{pct(safeBps(r.percent))}</td>
                                  <td className="tabular px-3 py-2.5 text-right font-medium">{usd(shares[j] ?? 0n)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>

              <Card className="p-5">
                <div className="grid gap-2 sm:grid-cols-2">
                  {[true, false].map((v) => (
                    <button
                      key={String(v)}
                      onClick={() => setFundNow(v)}
                      className={cx("rounded-xl p-4 text-left ring-1 transition", fundNow === v ? "bg-white/[0.04] ring-accent/50" : "ring-line hover:ring-line-2")}
                    >
                      <div className="flex items-center gap-2 text-[13px] font-medium">
                        {v ? <Lock className="size-4 text-accent" /> : <FolderGit2 className="size-4 text-fg-3" />}
                        {v ? "Create and fund now" : "Create as draft"}
                      </div>
                      <div className="mt-1 text-xs leading-relaxed text-fg-3">
                        {v ? `Deposits ${usd(totals.total)} USDC and locks all recipients in one wallet approval.` : "The project can review or propose a different split before you fund."}
                      </div>
                    </button>
                  ))}
                </div>
                <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl bg-white/[0.02] p-3 ring-1 ring-line">
                  <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} className="mt-0.5 size-4 accent-[#3ee8a5]" />
                  <span className="text-[13px] leading-relaxed text-fg-2">
                    I have checked every recipient address and percentage above. I understand they cannot be changed after funding, and that only the approval authority can release milestone funds.
                  </span>
                </label>
                {insufficient && (
                  <div className="mt-3 flex items-center gap-2 rounded-xl bg-warn/10 p-3 text-xs text-warn ring-1 ring-warn/25">
                    <AlertTriangle className="size-4 shrink-0" />
                    Your wallet holds {usd(usdcBal ?? 0n)} USDC. You need {usd(totals.total)}. Use the USDC button in the top bar to get devnet test USDC.
                  </div>
                )}
              </Card>
            </div>
          )}

          {/* Nav */}
          <div className="flex items-center justify-between gap-3 pt-2">
            <Button variant="ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
              <ArrowLeft className="size-4" /> Back
            </Button>
            <div className="flex items-center gap-3">
              {stepErrors[0] && <span className="hidden text-xs text-fg-3 md:inline">{stepErrors[0]}</span>}
              {step < 3 ? (
                <Button variant="primary" onClick={() => setStep((s) => s + 1)} disabled={!canNext}>
                  Continue <ArrowRight className="size-4" />
                </Button>
              ) : !publicKey ? (
                <WalletButton />
              ) : (
                <Button variant="primary" size="lg" onClick={submit} loading={busy} disabled={!acknowledged || insufficient}>
                  {fundNow ? <Lock className="size-4" /> : null}
                  {fundNow ? `Create & fund ${usd(totals.total)} USDC` : "Create draft grant"}
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Live summary */}
        <aside className="space-y-4 xl:sticky xl:top-24 xl:self-start">
          <Card className="overflow-hidden">
            <div className="border-b border-line px-5 py-4">
              <div className="text-xs text-fg-3">Live preview</div>
              <div className="mt-0.5 truncate text-sm font-medium">{name || "Untitled grant"}</div>
            </div>
            <div className="p-4">
              {milestones.length > 1 && (
                <div className="mb-3 flex gap-1 overflow-x-auto">
                  {milestones.map((m, i) => (
                    <button
                      key={m.id}
                      onClick={() => setPreviewIdx(i)}
                      className={cx("h-7 shrink-0 rounded-lg px-2.5 text-[11px] transition", previewIdx === i ? "bg-white/[0.08] text-fg" : "text-fg-3 hover:text-fg")}
                    >
                      M{i + 1}
                    </button>
                  ))}
                </div>
              )}
              <FlowGraph
                amount={totals.amounts[Math.min(previewIdx, milestones.length - 1)] ?? 0n}
                recipients={previewRecipients}
                sourceLabel={`Milestone ${Math.min(previewIdx, milestones.length - 1) + 1}`}
                state="preview"
                compact
              />
            </div>
            <dl className="space-y-2.5 border-t border-line px-5 py-4 text-[13px]">
              <Row k="Milestones" v={milestones.length} />
              <Row k="Total escrow" v={`${usd(totals.total)} USDC`} />
              <Row k="Dependencies" v={new Set(milestones.flatMap((m) => recipientsFor(m.id).filter((r) => r.role !== "project").map((r) => r.wallet))).size} />
              <Row k="Project" v={projectWallet && isKey(projectWallet) ? short(projectWallet) : "—"} mono />
              <Row k="Review window" v={REVIEW_WINDOWS.find((w) => w.secs === reviewWindow)?.label ?? `${reviewWindow}s`} />
              <Row k="Approver" v={approverMode === "me" ? (publicKey ? `You · ${short(publicKey)}` : "You") : isKey(approver) ? short(approver) : "—"} mono />
              {publicKey && <Row k="Your USDC" v={usdcBal !== undefined ? usd(usdcBal) : "—"} />}
            </dl>
          </Card>
          <div className="flex items-start gap-2.5 px-1 text-xs leading-relaxed text-fg-3">
            <Scale className="mt-0.5 size-3.5 shrink-0" />
            Shares are stored in basis points (10,000 = 100%). Integer maths only; rounding dust goes to the project.
          </div>
        </aside>
      </div>
    </>
  );
}

function Row({ k, v, mono }: { k: string; v: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-fg-3">{k}</dt>
      <dd className={cx("tabular truncate text-fg", mono && "font-mono text-xs")}>{v}</dd>
    </div>
  );
}

function RecipientEditor({
  title,
  list,
  errors,
  registry,
  onChange,
  onBalance,
  onFocus,
}: {
  title: string;
  list: RecipientDraft[];
  errors: string[];
  registry: { owner: PublicKey; name: string; repoUrl: string }[];
  onChange: (fn: (l: RecipientDraft[]) => RecipientDraft[]) => void;
  onBalance: () => void;
  onFocus: () => void;
}) {
  const sum = list.reduce((a, r) => a + (safeBps(r.percent) || 0), 0);
  const ok = sum === 10_000;
  const available = registry.filter((p) => !list.some((r) => r.wallet === p.owner.toBase58()));
  const set = (id: string, patch: Partial<RecipientDraft>) => onChange((l) => l.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  return (
    <Card onFocusCapture={onFocus}>
      <CardHeader
        title={title}
        hint={`${list.length} of 8 recipients`}
        action={
          <div className="flex items-center gap-2">
            <span className={cx("tabular rounded-full px-2.5 py-1 text-xs font-medium ring-1", ok ? "bg-accent/10 text-accent ring-accent/25" : "bg-warn/10 text-warn ring-warn/25")}>
              {pct(sum)} / 100%
            </span>
            {!ok && (
              <Button size="sm" variant="ghost" onClick={onBalance} title="Give the remainder to the project">
                <Scale className="size-3.5" /> Balance
              </Button>
            )}
          </div>
        }
      />
      <div className="space-y-2.5 p-4">
        {list.map((r, i) => {
          const isProject = r.id === "project";
          return (
            <div key={r.id} className="rounded-xl bg-elev-2/60 p-3 ring-1 ring-line">
              <div className="grid items-center gap-2 sm:grid-cols-[auto_1fr_1.3fr_110px_auto]">
                <span className="hidden size-2.5 rounded-full sm:block" style={{ background: colorFor(i) }} />
                <Input value={r.label} onChange={(e) => set(r.id, { label: e.target.value })} placeholder="Label" className="h-9" />
                <Input
                  value={r.wallet}
                  onChange={(e) => set(r.id, { wallet: e.target.value.trim() })}
                  placeholder="Recipient wallet"
                  className={cx("h-9 font-mono text-xs", isProject && "opacity-70")}
                  readOnly={isProject}
                  title={isProject ? "Set on the Project step" : undefined}
                />
                <div className="relative">
                  <Input
                    inputMode="decimal"
                    value={r.percent}
                    onChange={(e) => set(r.id, { percent: e.target.value.replace(/[^\d.]/g, "") })}
                    className="tabular h-9 pr-7 text-right"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-fg-3">%</span>
                </div>
                {isProject ? (
                  <Badge tone="accent" className="justify-self-start sm:justify-self-auto">Project</Badge>
                ) : (
                  <button onClick={() => onChange((l) => l.filter((x) => x.id !== r.id))} className="justify-self-end p-1 text-fg-3 hover:text-danger" aria-label="Remove recipient">
                    <Trash2 className="size-4" />
                  </button>
                )}
              </div>
              {!isProject && (
                <div className="mt-2 grid gap-2 sm:grid-cols-[auto_1fr_160px] sm:pl-[18px]">
                  <span className="hidden sm:block" />
                  <Input value={r.repoUrl} onChange={(e) => set(r.id, { repoUrl: e.target.value })} placeholder="Dependency repository URL (optional)" className="h-8 text-xs" />
                  <Select value={r.role} onChange={(e) => set(r.id, { role: e.target.value as Role })} className="h-8 text-xs">
                    <option value="dependency">Dependency</option>
                    <option value="contributor">Contributor</option>
                  </Select>
                </div>
              )}
            </div>
          );
        })}

        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            size="sm"
            variant="outline"
            disabled={list.length >= 8}
            onClick={() => onChange((l) => [...l, { id: uid(), label: "", repoUrl: "", wallet: "", role: "dependency", percent: "" }])}
          >
            <Plus className="size-3.5" /> Add dependency
          </Button>
          {available.slice(0, 4).map((p) => (
            <Button
              key={p.owner.toBase58()}
              size="sm"
              variant="ghost"
              className="ring-1 ring-line"
              disabled={list.length >= 8}
              onClick={() =>
                onChange((l) => [...l, { id: uid(), label: p.name.slice(0, 32), repoUrl: p.repoUrl, wallet: p.owner.toBase58(), role: "dependency", percent: "" }])
              }
            >
              <FolderGit2 className="size-3.5 text-violet" /> {p.name.slice(0, 22)}
            </Button>
          ))}
        </div>
        {errors.length > 0 && <p className="text-xs text-warn">{errors[0]}</p>}
      </div>
    </Card>
  );
}
