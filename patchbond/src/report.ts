/**
 * Signed, tamper-evident verdict reports.
 *
 * The report is canonical JSON (sorted keys, no whitespace). Its SHA-256 is
 * stored on-chain in the bond (`verdict_hash`), and the checker signs that
 * hash with the same ed25519 key the bond policy names as its checker. The
 * full JSON is posted in the PR comment. Anyone can recompute the hash from
 * the comment and compare it with the chain: an edited comment no longer
 * matches.
 */
import { ed25519 } from "@noble/curves/ed25519";
import { sha256 } from "@noble/hashes/sha256";
import { PublicKey, type Keypair } from "@solana/web3.js";

import type { CheckResult, PullRequestInput, Verdict } from "./engine";
import type { Finding } from "./checks";

export const REPORT_SCHEMA = "patchbond.report/v1";

export interface Report {
  schema: typeof REPORT_SCHEMA;
  repo: string;
  pr: number;
  headSha: string;
  author: string;
  /** Bond account address. */
  bond: string;
  /** Checker public key (base58). */
  checker: string;
  verdict: Verdict;
  findings: Finding[];
  checks: CheckResult["checks"];
  model: string | null;
  createdAt: string;
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const unhex = (s: string) => new Uint8Array(Buffer.from(s, "hex"));

export function buildReport(pr: PullRequestInput, result: CheckResult, bond: PublicKey, checker: PublicKey, now = new Date()): Report {
  if (result.decision !== "verdict" || !result.verdict) throw new Error("no verdict to report");
  return {
    schema: REPORT_SCHEMA,
    repo: pr.repo,
    pr: pr.number,
    headSha: pr.headSha,
    author: pr.author,
    bond: bond.toBase58(),
    checker: checker.toBase58(),
    verdict: result.verdict,
    findings: result.findings,
    checks: result.checks,
    model: result.model,
    createdAt: now.toISOString(),
  };
}

export interface SignedReport {
  report: Report;
  json: string;
  hash: Uint8Array;
  /** ed25519 signature over `hash`, hex. */
  signature: string;
}

export function signReport(report: Report, checker: Keypair): SignedReport {
  if (report.checker !== checker.publicKey.toBase58()) throw new Error("report names a different checker");
  const json = canonicalJson(report);
  const hash = sha256(new TextEncoder().encode(json));
  const signature = hex(ed25519.sign(hash, checker.secretKey.slice(0, 32)));
  return { report, json, hash, signature };
}

export interface Verification {
  ok: boolean;
  hashMatchesChain: boolean | null;
  signatureValid: boolean;
  hash: string;
  problems: string[];
}

/** Recomputes the hash from the JSON and checks the signature (and, if given, the on-chain hash). */
export function verifyReport(json: string, signatureHex: string, onChainHash?: Uint8Array | number[]): Verification {
  const problems: string[] = [];
  let report: Report;
  try {
    report = JSON.parse(json);
  } catch {
    return { ok: false, hashMatchesChain: null, signatureValid: false, hash: "", problems: ["report is not valid JSON"] };
  }
  if (canonicalJson(report) !== json) problems.push("report JSON is not in canonical form (it was edited)");
  const hash = sha256(new TextEncoder().encode(json));
  let signatureValid = false;
  try {
    signatureValid = ed25519.verify(unhex(signatureHex), hash, new PublicKey(report.checker).toBytes());
  } catch {
    signatureValid = false;
  }
  if (!signatureValid) problems.push("signature does not match the checker key");
  let hashMatchesChain: boolean | null = null;
  if (onChainHash) {
    hashMatchesChain = hex(Uint8Array.from(onChainHash)) === hex(hash);
    if (!hashMatchesChain) problems.push("report hash does not match the hash recorded on-chain");
  }
  return { ok: problems.length === 0, hashMatchesChain, signatureValid, hash: hex(hash), problems };
}

// ───────────────────────── GitHub comment ─────────────────────────

export const VERDICT_MARKER = "<!-- patchbond:verdict -->";
const ICON: Record<Verdict, string> = { pass: "✅", slop: "❌", unsure: "⚠️" };
const HEADLINE: Record<Verdict, string> = {
  pass: "Pass: the bond can be refunded",
  slop: "Slop: objective problems found",
  unsure: "Unsure: a maintainer will decide",
};
const NEXT: Record<Verdict, string> = {
  pass: "Every check passed, so the bond is being refunded in full.",
  slop:
    "Each problem below can be checked by hand. **The bot cannot take the bond.** Only a maintainer can forfeit it, and only before the deadline. If this is wrong, the author can press **Dispute** on the bond page (once). A fresh review then runs, and forfeit stays blocked until it does.",
  unsure: "Nothing here is a proven failure, so a maintainer will decide. If nobody decides before the deadline, the bond is refunded automatically.",
};

export function renderComment(
  s: SignedReport,
  links: { bondUrl: string; verifyUrl: string; txUrl?: string },
): string {
  const r = s.report;
  const rows = r.findings.map((f) => {
    const where = f.file ? `\`${f.file}${f.line ? `:${f.line}` : ""}\`` : "";
    const snippet = f.snippet ? `<br>\`${f.snippet.replace(/`/g, "'").slice(0, 140)}\`` : "";
    const kind = f.kind === "objective" ? "fact" : "judgment";
    return `| ${f.severity === "slop" ? "❌" : "⚠️"} ${f.title}${snippet} | ${kind} | ${where} |`;
  });
  const ran = r.checks.map((c) => `\`${c.id}\` ${c.status === "ran" ? "✓" : "–"}${c.note ? ` ${c.note}` : ""}`).join(" · ");
  return [
    VERDICT_MARKER,
    `### ${ICON[r.verdict]} PatchBond verdict: ${HEADLINE[r.verdict]}`,
    "",
    NEXT[r.verdict],
    "",
    rows.length ? ["| Finding | Type | Where |", "|---|---|---|", ...rows].join("\n") : "_No findings._",
    "",
    r.findings.filter((f) => f.detail).length
      ? `<details><summary>Details</summary>\n\n${r.findings.map((f) => `**${f.title}**\n${f.detail}`).join("\n\n")}\n</details>\n`
      : "",
    `<sub>Checks: ${ran}</sub>`,
    "",
    `<details><summary>🔏 Signed report (tamper-evident)</summary>`,
    "",
    "```json",
    s.json,
    "```",
    "",
    `- SHA-256: \`${Buffer.from(s.hash).toString("hex")}\` (also stored on-chain in the bond)`,
    `- Checker \`${r.checker}\` signature: \`${s.signature}\``,
    `- [Bond on-chain](${links.bondUrl})${links.txUrl ? ` · [verdict transaction](${links.txUrl})` : ""} · [verify this report](${links.verifyUrl})`,
    "</details>",
  ].join("\n");
}

/** Extracts the report JSON and signature from a verdict comment. */
export function parseComment(body: string): { json: string; signature: string } | null {
  const json = /```json\n([\s\S]*?)\n```/.exec(body)?.[1];
  const signature = /signature: `([0-9a-f]{128})`/.exec(body)?.[1];
  return json && signature ? { json, signature } : null;
}
