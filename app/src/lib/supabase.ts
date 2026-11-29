import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Optional off-chain metadata store. UnicornMesh works fully without it: every
 * financial fact is read from Solana. Supabase only adds richer metadata
 * (full evidence documents, activity search). It is never the authority for
 * balances, approvals or payments.
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export const supabase: SupabaseClient | null = url && key ? createClient(url, key) : null;
export const supabaseEnabled = !!supabase;

async function safe<T>(fn: () => PromiseLike<T>) {
  if (!supabase) return null;
  try {
    return await fn();
  } catch (e) {
    console.warn("Supabase write skipped:", e);
    return null;
  }
}

/** `grant` is reserved in Postgres, so the column is `grant_address`. */
const toRow = <T extends { grant: string }>({ grant, ...rest }: T) => ({ grant_address: grant, ...rest });

export const saveEvidence = (row: {
  milestone: string;
  grant: string;
  links: string[];
  note: string;
  evidence_hash: string;
  submitted_by: string;
}) => safe(() => supabase!.from("milestone_evidence").insert(toRow(row)));

export const logActivity = (row: { kind: string; grant: string; milestone?: string; actor: string; signature: string }) =>
  safe(() => supabase!.from("activity").insert(toRow(row)));

export const saveGrantMeta = (row: { grant: string; name: string; description: string; repo_url: string; funder: string }) =>
  safe(() => supabase!.from("grants").upsert(toRow(row)));
