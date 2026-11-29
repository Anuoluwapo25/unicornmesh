"use client";

import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronDown, Database, Radio, Search, XCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { verifyReport, type Report } from "@unicornmesh/patchbond/src/report";
import type { BondView } from "@unicornmesh/sdk";

import { short, timeAgo } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { Badge, Card, CardHeader, Empty, Input, Skeleton, type Tone } from "./ui";

interface ReportRow {
  bond: string;
  repo: string;
  pr_number: number;
  pr_url: string | null;
  contributor: string | null;
  verdict: "pass" | "slop" | "unsure";
  report_hash: string;
  report_json: string;
  signature: string;
  checker: string;
  created_at: string;
}

const VERDICT: Record<string, { tone: Tone; label: string }> = {
  pass: { tone: "accent", label: "Pass" },
  slop: { tone: "danger", label: "Slop" },
  unsure: { tone: "warn", label: "Unsure" },
};

/** Keeps search terms to characters that appear in repos, wallets and PR numbers (safe inside a PostgREST filter). */
const clean = (q: string) => q.trim().replace(/^#/, "").replace(/[^A-Za-z0-9/_.-]/g, "");

function useReports(term: string) {
  const qc = useQueryClient();
  const key = ["supabase-reports", term];
  const q = useQuery({
    queryKey: key,
    enabled: !!supabase,
    queryFn: async () => {
      let req = supabase!.from("patchbond_reports").select("*").order("created_at", { ascending: false }).limit(50);
      if (term) {
        req = /^\d+$/.test(term) ? req.eq("pr_number", Number(term)) : req.or(`repo.ilike.%${term}%,contributor.ilike.%${term}%`);
      }
      const { data, error } = await req;
      if (error) throw error;
      return data as ReportRow[];
    },
  });

  // Live: a new verdict anywhere refreshes the list without a page reload.
  const [live, setLive] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  useEffect(() => {
    if (!supabase) return;
    const channel = supabase
      .channel("patchbond-reports")
      .on("postgres_changes", { event: "*", schema: "public", table: "patchbond_reports" }, (payload) => {
        const row = payload.new as Partial<ReportRow>;
        if (row?.bond) setFresh(row.bond);
        qc.invalidateQueries({ queryKey: ["supabase-reports"] });
        qc.invalidateQueries({ queryKey: ["patchbond"] });
      })
      .subscribe((status) => setLive(status === "SUBSCRIBED"));
    return () => {
      supabase?.removeChannel(channel);
    };
  }, [qc]);

  return { ...q, live, fresh };
}

/**
 * Every signed checker report, stored in Supabase, searchable and live.
 * No row is trusted: each is re-hashed in the browser, its signature checked,
 * and the hash compared with the one recorded on the bond account on Solana.
 */
export function ReportSearch({ bonds }: { bonds: BondView[] | undefined }) {
  const [input, setInput] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setTerm(clean(input)), 250);
    return () => clearTimeout(t);
  }, [input]);
  const { data, isLoading, error, live, fresh } = useReports(term);
  const byBond = useMemo(() => new Map((bonds ?? []).map((b) => [b.address.toBase58(), b])), [bonds]);

  if (!supabase) return null;

  return (
    <Card>
      <CardHeader
        icon={<Database className="size-4" />}
        title="Checker reports"
        hint="Full signed reports, stored in Supabase. Each one is checked here against the hash on Solana, so an edited row is caught."
        action={
          <Badge tone={live ? "accent" : "neutral"} dot>
            <Radio className="size-3" /> {live ? "Live" : "Connecting"}
          </Badge>
        }
      />
      <div className="px-5 pb-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-fg-3" />
          <Input className="pl-10" placeholder="Search by repo, contributor wallet or PR number" value={input} onChange={(e) => setInput(e.target.value)} />
        </div>
      </div>
      {error ? (
        <div className="px-5 pb-5 text-[13.5px] text-danger">Could not read reports from Supabase.</div>
      ) : isLoading ? (
        <div className="space-y-3 px-5 pb-5">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
      ) : !data?.length ? (
        <Empty icon={<Search className="size-5" />} title={term ? "No reports match" : "No reports yet"} body={term ? "Try a repo name like acme/indexer, a wallet, or a PR number." : "Each verdict the checker records appears here the moment it lands."} />
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {data.map((r) => (
            <ReportItem key={r.bond} row={r} bond={byBond.get(r.bond)} chainLoaded={!!bonds} highlight={fresh === r.bond} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function ReportItem({ row, bond, chainLoaded, highlight }: { row: ReportRow; bond: BondView | undefined; chainLoaded: boolean; highlight: boolean }) {
  const [open, setOpen] = useState(false);
  const report = useMemo(() => {
    try {
      return JSON.parse(row.report_json) as Report;
    } catch {
      return null;
    }
  }, [row.report_json]);
  const check = useMemo(() => {
    if (!bond) return null;
    const c = verifyReport(row.report_json, row.signature, bond.verdictHash);
    // The verdict, repo and PR columns are only for search. The signed report is what counts,
    // so an edited column is flagged instead of being shown as fact.
    const edited = report && (report.verdict !== row.verdict || report.bond !== row.bond || report.pr !== row.pr_number || report.repo !== row.repo);
    return edited ? { ...c, ok: false, problems: [...c.problems, "a column in the database was edited: it no longer matches the signed report"] } : c;
  }, [row, bond, report]);
  // Show the verdict from the signed report, never from the editable column.
  const v = VERDICT[report?.verdict ?? row.verdict] ?? VERDICT.unsure;

  return (
    <li className={highlight ? "bg-accent-soft transition-colors" : undefined}>
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-fg/[0.03]">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-medium text-fg">
            {row.repo} <span className="font-normal text-fg-3">#{row.pr_number}</span>
          </div>
          <div className="mt-0.5 truncate text-[12.5px] text-fg-3">
            {row.contributor ? `by ${short(row.contributor)} · ` : ""}
            {timeAgo(Date.parse(row.created_at) / 1000)} · {report?.findings.length ?? 0} finding{report?.findings.length === 1 ? "" : "s"}
          </div>
        </div>
        <Badge tone={v.tone}>{v.label}</Badge>
        <ChainCheck check={check} chainLoaded={chainLoaded} />
        <ChevronDown className={`size-4 shrink-0 text-fg-3 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="space-y-3 px-5 pb-5 text-[13.5px]">
          {report?.findings.length ? (
            <ul className="space-y-2">
              {report.findings.map((f, i) => (
                <li key={i} className="rounded-xl bg-elev-2 px-4 py-3">
                  <div className="font-medium text-fg">
                    {f.title}
                    {f.file && (
                      <span className="ml-2 font-mono text-[12px] font-normal text-fg-3">
                        {f.file}
                        {f.line ? `:${f.line}` : ""}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-fg-2">{f.detail}</div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="text-fg-2">No problems found: every check passed.</div>
          )}
          <dl className="grid gap-x-4 gap-y-1 font-mono text-[12px] text-fg-3 sm:grid-cols-[auto_1fr]">
            <dt>report sha256</dt>
            <dd className="truncate">{row.report_hash}</dd>
            <dt>on-chain hash</dt>
            <dd className="truncate">{bond ? Buffer.from(bond.verdictHash).toString("hex") : "—"}</dd>
            <dt>checker</dt>
            <dd className="truncate">{row.checker}</dd>
          </dl>
          {check && !check.ok && <div className="text-danger">{check.problems.join(" · ")}</div>}
          <Link href={`/bond/${row.repo}/${row.pr_number}`} className="inline-block font-medium text-accent-fg underline-offset-4 hover:underline">
            Open the bond →
          </Link>
        </div>
      )}
    </li>
  );
}

function ChainCheck({ check, chainLoaded }: { check: ReturnType<typeof verifyReport> | null; chainLoaded: boolean }) {
  if (!check)
    return (
      <Badge tone="neutral" className="hidden sm:inline-flex">
        {chainLoaded ? "Bond not on this network" : "Checking chain…"}
      </Badge>
    );
  return check.ok ? (
    <Badge tone="accent" className="hidden sm:inline-flex">
      <CheckCircle2 className="size-3.5" /> Matches on-chain
    </Badge>
  ) : (
    <Badge tone="danger" className="hidden sm:inline-flex">
      <XCircle className="size-3.5" /> Doesn&apos;t match chain
    </Badge>
  );
}
