/**
 * Runs every check on a pull request and turns the findings into a verdict.
 *
 *   CI still running           → wait (no verdict yet)
 *   any objective finding      → slop    (maintainer MAY forfeit; never automatic)
 *   any judgment finding       → unsure  (maintainer decides)
 *   otherwise                  → pass    (anyone can refund)
 */
import type Anthropic from "@anthropic-ai/sdk";

import {
  checkCi,
  checkEmptyChange,
  checkImports,
  checkInjection,
  checkTestClaim,
  checkUndefinedCalls,
  diffsOf,
  sourceFiles,
  type CiStatus,
  type Finding,
} from "./checks";
import { reviewClaims, CLAIM_MODEL } from "./claims";
import type { ChangedFile } from "./diff";
import type { RepoSnapshot } from "./repo";

export type Verdict = "pass" | "slop" | "unsure";

export interface PullRequestInput {
  /** "owner/name" */
  repo: string;
  number: number;
  title: string;
  body: string;
  author: string;
  headSha: string;
  files: ChangedFile[];
  ci: CiStatus;
}

export interface CheckRun {
  id: string;
  status: "ran" | "skipped";
  note?: string;
}

export interface CheckResult {
  decision: "wait" | "verdict";
  verdict: Verdict | null;
  findings: Finding[];
  checks: CheckRun[];
  model: string | null;
}

export async function runChecks(
  pr: PullRequestInput,
  snapshot: RepoSnapshot,
  opts: { anthropic?: Anthropic | null } = {},
): Promise<CheckResult> {
  const checks: CheckRun[] = [];
  const findings: Finding[] = [];
  const run = (id: string, f: Finding[], note?: string) => {
    checks.push({ id, status: "ran", note });
    findings.push(...f);
  };

  if (pr.ci.state === "pending") {
    return {
      decision: "wait",
      verdict: null,
      findings: [],
      checks: [{ id: "ci", status: "skipped", note: `waiting for: ${pr.ci.pending.join(", ") || "CI"}` }],
      model: null,
    };
  }
  if (snapshot.sha !== pr.headSha) throw new Error(`snapshot ${snapshot.sha} is not the PR head ${pr.headSha}`);

  const diffs = diffsOf(pr.files);

  if (pr.ci.state === "none") checks.push({ id: "ci", status: "skipped", note: "no CI configured" });
  else run("ci", checkCi(pr.ci), pr.ci.state);
  run("empty_change", checkEmptyChange(pr.title, pr.files, diffs));
  run("imports", checkImports(snapshot, diffs));
  if (snapshot.truncated) checks.push({ id: "undefined_calls", status: "skipped", note: "repository too large to search completely" });
  else {
    const r = checkUndefinedCalls(snapshot, diffs);
    run("undefined_calls", r.findings, `${r.searched} files searched`);
  }
  run("claims_tests", checkTestClaim(pr.title, pr.body, pr.files));
  run("prompt_injection", checkInjection(pr.title, pr.body, diffs));

  const opaque = sourceFiles(pr.files).filter((f) => !f.patch && f.status !== "removed" && f.additions + f.deletions > 0);
  if (opaque.length) {
    findings.push({
      check: "diff_unavailable",
      kind: "judgment",
      severity: "unsure",
      title: "Some changed source files could not be analysed",
      detail: `GitHub returned no diff for: ${opaque.map((f) => f.path).join(", ")}.`,
    });
  }

  let model: string | null = null;
  const objective = findings.some((f) => f.kind === "objective");
  if (!opts.anthropic) checks.push({ id: "claim_review", status: "skipped", note: "AI review not configured" });
  else if (objective) checks.push({ id: "claim_review", status: "skipped", note: "objective failures already found" });
  else {
    const r = await reviewClaims(opts.anthropic, pr);
    model = CLAIM_MODEL;
    run("claim_review", r.findings, r.note);
  }

  const verdict: Verdict = findings.some((f) => f.severity === "slop" && f.kind === "objective")
    ? "slop"
    : findings.some((f) => f.severity !== "info")
      ? "unsure"
      : "pass";
  return { decision: "verdict", verdict, findings, checks, model };
}
