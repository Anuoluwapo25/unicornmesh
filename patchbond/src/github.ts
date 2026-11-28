/** Minimal GitHub REST client for the PatchBond bot (bot account token). */
import { createHmac, timingSafeEqual } from "node:crypto";

import type { CiStatus } from "./checks";
import type { ChangedFile } from "./diff";
import type { PullRequestInput } from "./engine";
import { snapshotFromTarball, type RepoSnapshot } from "./repo";

export const LABELS = {
  awaiting: "patchbond: awaiting bond",
  bonded: "patchbond: bonded",
  pass: "patchbond: pass",
  slop: "patchbond: slop",
  unsure: "patchbond: unsure",
  exempt: "patchbond: exempt",
} as const;
const VERDICT_LABELS = [LABELS.pass, LABELS.slop, LABELS.unsure];

export interface Pull {
  number: number;
  state: "open" | "closed";
  merged: boolean;
  title: string;
  body: string | null;
  user: { login: string; type: string };
  author_association: string;
  head: { sha: string };
  html_url: string;
  created_at: string;
  labels: { name: string }[];
}

export interface IssueComment {
  id: number;
  body: string;
  html_url: string;
  created_at: string;
  user: { login: string; type: string };
  author_association: string;
}

export class GitHubError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Verifies `X-Hub-Signature-256` over the raw request body. */
export function verifyWebhook(secret: string, rawBody: string, signature: string | null): boolean {
  if (!signature?.startsWith("sha256=")) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`);
  const got = Buffer.from(signature);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

export class GitHub {
  constructor(
    private readonly token: string,
    private readonly api = "https://api.github.com",
  ) {}

  private async req<T>(method: string, path: string, body?: unknown, accept = "application/vnd.github+json"): Promise<T> {
    const res = await fetch(path.startsWith("http") ? path : `${this.api}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: accept,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "patchbond-bot",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new GitHubError(res.status, `${method} ${path}: ${res.status} ${await res.text()}`);
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  private async paged<T>(path: string, max = 3000): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; out.length < max; page++) {
      const sep = path.includes("?") ? "&" : "?";
      const batch = await this.req<T[]>("GET", `${path}${sep}per_page=100&page=${page}`);
      out.push(...batch);
      if (batch.length < 100) break;
    }
    return out;
  }

  getPull = (repo: string, n: number) => this.req<Pull>("GET", `/repos/${repo}/pulls/${n}`);
  closePull = (repo: string, n: number) => this.req("PATCH", `/repos/${repo}/pulls/${n}`, { state: "closed" });
  getIssue = (repo: string, n: number) => this.req<{ assignees: { login: string }[]; pull_request?: unknown }>("GET", `/repos/${repo}/issues/${n}`);
  listComments = (repo: string, n: number) => this.paged<IssueComment>(`/repos/${repo}/issues/${n}/comments`);
  createComment = (repo: string, n: number, body: string) => this.req<IssueComment>("POST", `/repos/${repo}/issues/${n}/comments`, { body });
  updateComment = (repo: string, id: number, body: string) => this.req<IssueComment>("PATCH", `/repos/${repo}/issues/comments/${id}`, { body });
  react = (repo: string, commentId: number, content: "+1" | "eyes" | "rocket" | "confused") =>
    this.req("POST", `/repos/${repo}/issues/comments/${commentId}/reactions`, { content });

  async listFiles(repo: string, n: number): Promise<ChangedFile[]> {
    const raw = await this.paged<{ filename: string; status: ChangedFile["status"]; previous_filename?: string; patch?: string; additions: number; deletions: number }>(
      `/repos/${repo}/pulls/${n}/files`,
    );
    return raw.map((f) => ({ path: f.filename, status: f.status, previousPath: f.previous_filename, patch: f.patch, additions: f.additions, deletions: f.deletions }));
  }

  /** Replaces PatchBond's own labels with `label`, leaving the project's labels alone. */
  async setLabel(repo: string, n: number, label: string | null, current: { name: string }[]) {
    for (const l of current) {
      if (l.name.startsWith("patchbond:") && l.name !== label) {
        await this.req("DELETE", `/repos/${repo}/issues/${n}/labels/${encodeURIComponent(l.name)}`).catch(() => {});
      }
    }
    if (label && !current.some((l) => l.name === label)) await this.req("POST", `/repos/${repo}/issues/${n}/labels`, { labels: [label] });
  }

  /** Check runs + legacy commit statuses for a commit, combined. */
  async ciStatus(repo: string, sha: string): Promise<CiStatus> {
    const runs = await this.req<{ check_runs: { name: string; status: string; conclusion: string | null }[] }>(
      "GET",
      `/repos/${repo}/commits/${sha}/check-runs?per_page=100`,
    );
    const combined = await this.req<{ state: string; statuses: { context: string; state: string }[] }>("GET", `/repos/${repo}/commits/${sha}/status`);
    const failing: string[] = [];
    const pending: string[] = [];
    for (const r of runs.check_runs) {
      if (r.status !== "completed") pending.push(r.name);
      else if (r.conclusion === "failure" || r.conclusion === "timed_out") failing.push(r.name);
    }
    for (const s of combined.statuses) {
      if (s.state === "pending") pending.push(s.context);
      else if (s.state === "failure" || s.state === "error") failing.push(s.context);
    }
    const total = runs.check_runs.length + combined.statuses.length;
    const state: CiStatus["state"] = total === 0 ? "none" : pending.length ? "pending" : failing.length ? "failure" : "success";
    return { state, failing, pending };
  }

  async snapshot(repo: string, sha: string): Promise<RepoSnapshot> {
    const res = await fetch(`${this.api}/repos/${repo}/tarball/${sha}`, {
      headers: { Authorization: `Bearer ${this.token}`, "User-Agent": "patchbond-bot", "X-GitHub-Api-Version": "2022-11-28" },
      redirect: "follow",
    });
    if (!res.ok) throw new GitHubError(res.status, `tarball ${repo}@${sha}: ${res.status}`);
    return snapshotFromTarball(sha, new Uint8Array(await res.arrayBuffer()));
  }

  async prInput(repo: string, pull: Pull): Promise<PullRequestInput> {
    const [files, ci] = await Promise.all([this.listFiles(repo, pull.number), this.ciStatus(repo, pull.head.sha)]);
    return { repo, number: pull.number, title: pull.title, body: pull.body ?? "", author: pull.user.login, headSha: pull.head.sha, files, ci };
  }

  searchOpenPrs = (q: string) =>
    this.req<{ items: { number: number; repository_url: string; created_at: string; labels: { name: string }[] }[] }>(
      "GET",
      `/search/issues?q=${encodeURIComponent(q)}&per_page=100`,
    );
}

export const isVerdictLabel = (name: string) => VERDICT_LABELS.includes(name as (typeof VERDICT_LABELS)[number]);
