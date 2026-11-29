"use client";

import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, Transaction } from "@solana/web3.js";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Ban, CheckCircle2, Copy, FileCheck2, GitPullRequest, Lock, ShieldAlert, ShieldCheck, Undo2 } from "lucide-react";
import { useParams, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { fromBaseUnits } from "@unicornmesh/sdk";

import { FaucetButton } from "@/components/faucet-button";
import { WalletButton } from "@/components/wallet-button";
import { Address, Badge, Button, Card, CardHeader, Empty, Input, Skeleton, cx, type Tone } from "@/components/ui";
import { explorerUrl } from "@/lib/config";
import { useClient, useUsdcBalance } from "@/lib/data";
import { runTx } from "@/lib/tx";
import { useNow } from "@/lib/use-now";

interface Finding {
  check: string;
  kind: "objective" | "judgment";
  severity: "slop" | "unsure" | "info";
  title: string;
  detail: string;
  file?: string;
  line?: number;
  snippet?: string;
}
interface PrState {
  pull: { number: number; title: string; url: string; author: string; state: string; merged: boolean; headSha: string };
  policy: { address: string; maintainer: string; checker: string; mint: string; decisionWindowSecs: number; active: boolean; openBonds: number } | null;
  bond: {
    address: string;
    contributor: string;
    amount: string;
    status: "open" | "refunded" | "forfeited";
    verdict: "none" | "pass" | "slop" | "unsure";
    verdictUri: string;
    verdictHash: string;
    verdictCount: number;
    verdictCountAtDispute: number;
    disputed: boolean;
    decisionNote: string;
    openedAt: number;
    decisionDeadline: number;
    closedAt: number;
  } | null;
  linkedWallet: string | null;
  quote: string | null;
  report: { json: string; signature: string; commentUrl: string } | null;
  verification: { ok: boolean; hashMatchesChain: boolean | null; signatureValid: boolean; hash: string; problems: string[] } | null;
  error?: string;
  /** "chain": built from Solana and the report saved in Supabase, without GitHub. */
  source?: "chain";
}

const VERDICT: Record<string, { tone: Tone; label: string }> = {
  none: { tone: "neutral", label: "Checks running" },
  pass: { tone: "accent", label: "Pass" },
  slop: { tone: "danger", label: "Slop" },
  unsure: { tone: "warn", label: "Unsure" },
};
const STATUS: Record<string, { tone: Tone; label: string }> = {
  open: { tone: "sky", label: "Bond held" },
  refunded: { tone: "accent", label: "Refunded" },
  forfeited: { tone: "danger", label: "Forfeited" },
};

function fmtLeft(secs: number) {
  if (secs <= 0) return "passed";
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return d ? `${d}d ${h}h left` : h ? `${h}h ${m}m left` : `${m}m left`;
}

export default function BondClient() {
  const { owner, repo, pr } = useParams<{ owner: string; repo: string; pr: string }>();
  const search = useSearchParams();
  const full = `${owner}/${repo}`;
  const n = Number(pr);
  const { publicKey, signTransaction } = useWallet();
  const { connection } = useConnection();
  const client = useClient();
  const now = useNow();
  const wallet = publicKey?.toBase58() ?? search.get("wallet") ?? "";

  const q = useQuery<PrState>({
    queryKey: ["patchbond", full, n, wallet],
    queryFn: async () => {
      const res = await fetch(`/api/patchbond/pr?repo=${encodeURIComponent(full)}&pr=${n}${wallet ? `&wallet=${wallet}` : ""}`);
      return res.json();
    },
    refetchInterval: (query) => (query.state.data?.bond && query.state.data.bond.status === "open" ? 5000 : false),
  });
  const { data: usdc } = useUsdcBalance(publicKey, q.data?.policy ? new PublicKey(q.data.policy.mint) : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");

  if (q.isLoading) return <Skeleton className="h-96 rounded-[28px]" />;
  const d = q.data;
  if (!d || d.error) {
    return (
      <Card>
        <Empty title="We couldn't load this pull request" body={d?.error ?? "Please try again."} />
      </Card>
    );
  }
  const { pull, policy, bond } = d;
  const isContributor = bond && publicKey?.toBase58() === bond.contributor;
  const isMaintainer = policy && publicKey?.toBase58() === policy.maintainer;
  const pastDeadline = bond ? now >= bond.decisionDeadline : false;
  const command = publicKey ? `/patchbond wallet ${publicKey.toBase58()}` : "";
  const linked = publicKey && d.linkedWallet === publicKey.toBase58();
  const findings: Finding[] = d.report ? JSON.parse(d.report.json).findings : [];

  const post = async () => {
    if (!publicKey || !signTransaction) return;
    setBusy("post");
    const out = await runTx("Posting your bond…", async () => {
      const res = await fetch("/api/patchbond/prepare", { method: "POST", body: JSON.stringify({ repo: full, pr: n, wallet: publicKey.toBase58() }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      // The checker already signed as fee payer; any change to the transaction would invalidate that.
      const signed = await signTransaction(Transaction.from(Buffer.from(body.transaction, "base64")));
      const sig = await connection.sendRawTransaction(signed.serialize());
      await connection.confirmTransaction(sig, "confirmed");
      await fetch("/api/patchbond/confirm", { method: "POST", body: JSON.stringify({ repo: full, pr: n }) });
      return sig;
    });
    setBusy(null);
    if (out) q.refetch();
  };
  const act = async (kind: "refund" | "forfeit" | "dispute") => {
    if (!bond) return;
    const addr = new PublicKey(bond.address);
    setBusy(kind);
    const labels = { refund: "Refunding the bond…", forfeit: "Forfeiting the bond…", dispute: "Disputing the verdict…" };
    const out = await runTx(labels[kind], async () => {
      const ixs =
        kind === "refund" ? await client.refundBondIxs(addr, note) : kind === "forfeit" ? await client.forfeitBondIxs(addr, note) : [await client.disputeVerdictIx(addr)];
      const sigs = await client.send(ixs);
      if (kind === "dispute") await fetch("/api/patchbond/dispute", { method: "POST", body: JSON.stringify({ repo: full, pr: n }) });
      return sigs;
    });
    setBusy(null);
    if (out) {
      setNote("");
      q.refetch();
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-fg-3">
          <GitPullRequest className="size-4" />
          <a href={pull.url} target="_blank" rel="noreferrer" className="hover:text-fg">
            {full}#{pull.number}
          </a>
          <span>· by @{pull.author}</span>
          {pull.merged ? <Badge tone="violet">Merged</Badge> : pull.state === "closed" ? <Badge>Closed</Badge> : null}
        </div>
        <h1 className="mt-2 text-[28px] font-semibold leading-tight tracking-[-0.02em] text-fg">{pull.title}</h1>
      </div>

      {!policy ? (
        <Card>
          <Empty icon={<Lock />} title="This repository isn't using PatchBond" body="No bond policy on-chain names this repository." />
        </Card>
      ) : !bond ? (
        <Card>
          <CardHeader icon={<Lock className="size-4" />} title="Post a refundable bond" hint="Real work gets every cent back. You need no SOL: the bot pays the fees." />
          <div className="space-y-4 px-6 pb-6 pt-2">
            <div className="rounded-2xl bg-elev-2 p-5">
              <div className="text-[13px] text-fg-3">Your bond</div>
              <div className="tabular mt-1 text-[36px] font-semibold leading-none tracking-[-0.03em]">{d.quote ? fromBaseUnits(BigInt(d.quote)) : "—"} <span className="text-[18px] text-fg-3">USDC</span></div>
              <div className="mt-2 text-[13px] text-fg-3">
                Priced on-chain from how busy the repository is ({policy.openBonds} open bonds) and your history across every PatchBond repository.
              </div>
            </div>
            <Step n={1} done={!!publicKey} title="Connect the wallet you'll pay from">
              {!publicKey && <WalletButton />}
            </Step>
            <Step n={2} done={!!linked} title={`Prove it's yours: comment this on the PR as @${pull.author}`}>
              {publicKey && !linked && (
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded-xl bg-elev-2 px-3 py-2 text-[13px]">{command}</code>
                  <Button size="sm" onClick={() => navigator.clipboard.writeText(command).then(() => toast.success("Copied"))}>
                    <Copy className="size-3.5" /> Copy
                  </Button>
                  <Button size="sm" variant="outline" href={pull.url}>
                    Open PR <ArrowUpRight className="size-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => q.refetch()}>
                    I've commented
                  </Button>
                </div>
              )}
            </Step>
            <Step n={3} done={false} title="Post the bond">
              {publicKey && linked && (
                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="accent" loading={busy === "post"} onClick={post} disabled={pull.state !== "open" || (usdc !== undefined && d.quote !== null && usdc < BigInt(d.quote))}>
                    <Lock className="size-4" /> Post {d.quote ? fromBaseUnits(BigInt(d.quote)) : ""} USDC bond
                  </Button>
                  {usdc !== undefined && d.quote !== null && usdc < BigInt(d.quote) && <FaucetButton />}
                </div>
              )}
            </Step>
          </div>
        </Card>
      ) : (
        <>
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-4 p-6">
              <div>
                <div className="text-[13px] text-fg-3">Bond</div>
                <div className="tabular mt-1 text-[36px] font-semibold leading-none tracking-[-0.03em]">
                  {fromBaseUnits(BigInt(bond.amount))} <span className="text-[18px] text-fg-3">USDC</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Badge tone={STATUS[bond.status].tone} dot>
                    {STATUS[bond.status].label}
                  </Badge>
                  <Badge tone={VERDICT[bond.verdict].tone}>Verdict: {VERDICT[bond.verdict].label}</Badge>
                  {bond.disputed && <Badge tone="violet">Disputed</Badge>}
                </div>
              </div>
              <div className="space-y-1.5 text-right text-[13px] text-fg-3">
                <div>
                  Contributor <Address value={bond.contributor} />
                </div>
                <div>
                  Bond account <Address value={bond.address} />
                </div>
                {bond.status === "open" && <div>Decision deadline: {fmtLeft(bond.decisionDeadline - now)}</div>}
              </div>
            </div>
            {bond.decisionNote && <div className="mx-6 mb-6 rounded-2xl bg-elev-2 px-4 py-3 text-[14px]">“{bond.decisionNote}”</div>}
          </Card>

          {bond.status === "open" && (isContributor || isMaintainer || bond.verdict === "pass" || pastDeadline) && (
            <Card>
              <CardHeader title="Actions" hint={isMaintainer ? "You are the maintainer of this policy." : isContributor ? "You posted this bond." : "Anyone can do this now."} />
              <div className="space-y-3 px-6 pb-6 pt-2">
                {isMaintainer && <Input placeholder="Note (required to forfeit): what is wrong with the change" value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} />}
                <div className="flex flex-wrap gap-2">
                  {(isMaintainer || bond.verdict === "pass" || pastDeadline) && (
                    <Button variant="accent" loading={busy === "refund"} onClick={() => act("refund")}>
                      <Undo2 className="size-4" /> Refund to contributor
                    </Button>
                  )}
                  {isMaintainer && !pastDeadline && (bond.verdict === "slop" || bond.verdict === "unsure") && (
                    <Button variant="danger" loading={busy === "forfeit"} onClick={() => act("forfeit")} disabled={!note.trim() || (bond.disputed && bond.verdictCount <= bond.verdictCountAtDispute)}>
                      <Ban className="size-4" /> Forfeit
                    </Button>
                  )}
                  {isContributor && !bond.disputed && !pastDeadline && (bond.verdict === "slop" || bond.verdict === "unsure") && (
                    <Button variant="outline" loading={busy === "dispute"} onClick={() => act("dispute")}>
                      <ShieldAlert className="size-4" /> Dispute verdict
                    </Button>
                  )}
                </div>
                <p className="text-[12px] text-fg-3">
                  The program enforces these rules: only the maintainer can forfeit, only on a Slop or Unsure verdict, before the deadline and with a reason. A dispute blocks forfeit until a fresh verdict. After the deadline anyone can refund.
                </p>
              </div>
            </Card>
          )}

          {findings.length > 0 && (
            <Card>
              <CardHeader icon={<FileCheck2 className="size-4" />} title="Findings" hint="Facts can be checked by hand. Judgments go to the maintainer." />
              <ul className="divide-y divide-line px-6 pb-4">
                {findings.map((f, i) => (
                  <li key={i} className="py-3">
                    <div className="flex items-start gap-2">
                      <Badge tone={f.severity === "slop" ? "danger" : "warn"}>{f.kind === "objective" ? "fact" : "judgment"}</Badge>
                      <div className="min-w-0">
                        <div className="font-medium text-fg">{f.title}</div>
                        {f.file && (
                          <div className="mt-0.5 text-[12px] text-fg-3">
                            {f.file}
                            {f.line ? `:${f.line}` : ""}
                          </div>
                        )}
                        {f.snippet && <code className="mt-1.5 block overflow-x-auto rounded-lg bg-elev-2 px-2.5 py-1.5 text-[12px]">{f.snippet}</code>}
                        <p className="mt-1.5 whitespace-pre-line text-[13px] text-fg-2">{f.detail}</p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {d.report && d.verification && (
            <Card id="verify">
              <CardHeader
                icon={d.verification.ok ? <ShieldCheck className="size-4" /> : <ShieldAlert className="size-4" />}
                title={d.verification.ok ? "Verdict verified" : "Verdict does NOT verify"}
                hint={d.source === "chain" ? "Recomputed here from the signed report saved in Supabase, and checked against Solana." : "Recomputed here from the PR comment, independently of the bot."}
              />
              <div className="space-y-2 px-6 pb-6 pt-2 text-[13px]">
                <Check ok={d.verification.signatureValid} label="Signed by the policy's checker key" detail={policy.checker} />
                <Check ok={!!d.verification.hashMatchesChain} label="Report hash matches the hash stored on-chain" detail={`${d.verification.hash.slice(0, 16)}… vs ${bond.verdictHash.slice(0, 16)}…`} />
                <Check ok={!d.verification.problems.some((p) => p.includes("canonical"))} label={d.source === "chain" ? "Report has not been edited" : "Comment has not been edited"} />
                <div className="flex flex-wrap gap-3 pt-2">
                  {d.source !== "chain" && (
                    <a className="inline-flex items-center gap-1 text-fg-2 hover:text-fg" href={d.report.commentUrl} target="_blank" rel="noreferrer">
                      Verdict comment <ArrowUpRight className="size-3.5" />
                    </a>
                  )}
                  <a className="inline-flex items-center gap-1 text-fg-2 hover:text-fg" href={explorerUrl("address", bond.address)} target="_blank" rel="noreferrer">
                    Bond on-chain <ArrowUpRight className="size-3.5" />
                  </a>
                </div>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function Step({ n, done, title, children }: { n: number; done: boolean; title: string; children?: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className={cx("grid size-7 shrink-0 place-items-center rounded-full text-[13px] font-semibold", done ? "bg-accent text-on-accent" : "bg-elev-2 text-fg-2")}>
        {done ? <CheckCircle2 className="size-4" /> : n}
      </span>
      <div className="min-w-0 flex-1 space-y-2 pt-0.5">
        <div className={cx("text-[14px]", done ? "text-fg-3 line-through" : "font-medium text-fg")}>{title}</div>
        {children}
      </div>
    </div>
  );
}

function Check({ ok, label, detail }: { ok: boolean; label: string; detail?: string }) {
  return (
    <div className="flex items-start gap-2">
      {ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-accent-fg" /> : <Ban className="mt-0.5 size-4 shrink-0 text-danger" />}
      <div>
        <div className="text-fg">{label}</div>
        {detail && <div className="break-all text-[12px] text-fg-3">{detail}</div>}
      </div>
    </div>
  );
}

