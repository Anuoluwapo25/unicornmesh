/**
 * Saves every signed checker report to Supabase (table `patchbond_reports`).
 *
 * Solana stores only the report's SHA-256. Supabase keeps the full report so
 * it can be searched and shown even if the GitHub comment is edited or
 * deleted. A row is never trusted on its own: readers recompute the hash and
 * compare it with the bond account on-chain (see `verifyReport`).
 *
 * Uses the Supabase REST API directly, with the service role key, so it has
 * no extra dependency. Server-side only: never ship that key to a browser.
 */
import type { PublicKey } from "@solana/web3.js";

import type { SignedReport } from "./report";

export interface SavedReport {
  signed: SignedReport;
  prUrl: string;
  contributor: PublicKey;
}

export type ReportSink = (r: SavedReport) => Promise<void>;

export const REPORTS_TABLE = "patchbond_reports";

export function supabaseReportSink(url: string, serviceKey: string, fetchImpl: typeof fetch = fetch): ReportSink {
  const endpoint = `${url.replace(/\/+$/, "")}/rest/v1/${REPORTS_TABLE}?on_conflict=bond`;
  return async ({ signed, prUrl, contributor }) => {
    const r = signed.report;
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
        // A re-check (new commit, dispute) replaces the bond's previous report.
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify({
        bond: r.bond,
        repo: r.repo,
        pr_number: r.pr,
        pr_url: prUrl,
        contributor: contributor.toBase58(),
        verdict: r.verdict,
        report_hash: Buffer.from(signed.hash).toString("hex"),
        report_json: signed.json,
        signature: signed.signature,
        checker: r.checker,
        created_at: r.createdAt,
      }),
    });
    if (!res.ok) throw new Error(`Supabase ${res.status}: ${(await res.text()).slice(0, 200)}`);
  };
}

/** The sink from environment variables, or null when Supabase isn't configured. */
export function reportSinkFromEnv(env: Record<string, string | undefined> = process.env): ReportSink | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? supabaseReportSink(url, key) : null;
}
