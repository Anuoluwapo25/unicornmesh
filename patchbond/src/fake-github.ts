/**
 * In-memory GitHub with the same surface the bot uses. Lets the full bot run
 * end-to-end against a real Solana validator in tests and the offline demo,
 * with no network access to GitHub.
 */
import type { CiStatus } from "./checks";
import type { ChangedFile } from "./diff";
import { GitHub, GitHubError, type IssueComment, type Pull } from "./github";
import type { RepoSnapshot } from "./repo";

interface FakePr {
  pull: Pull;
  files: ChangedFile[];
  ci: CiStatus;
  snapshot: RepoSnapshot;
  comments: IssueComment[];
}

export class FakeGitHub extends GitHub {
  readonly prs = new Map<string, FakePr>();
  readonly issues = new Map<string, { assignees: { login: string }[] }>();
  private nextId = 1;

  constructor() {
    super("fake-token", "http://fake.invalid");
    const get = (repo: string, n: number) => {
      const pr = this.prs.get(`${repo}#${n}`);
      if (!pr) throw new GitHubError(404, `no PR ${repo}#${n}`);
      return pr;
    };
    this.getPull = async (repo, n) => structuredClone(get(repo, n).pull);
    this.closePull = async (repo, n) => {
      get(repo, n).pull.state = "closed";
    };
    this.getIssue = async (repo, n) => {
      const i = this.issues.get(`${repo}#${n}`);
      if (!i) throw new GitHubError(404, "no issue");
      return i;
    };
    this.listComments = async (repo, n) => structuredClone(get(repo, n).comments);
    this.createComment = async (repo, n, body) => {
      const c: IssueComment = {
        id: this.nextId++,
        body,
        html_url: `https://github.com/${repo}/pull/${n}#issuecomment-${this.nextId}`,
        created_at: new Date().toISOString(),
        user: { login: "patchbond-bot", type: "Bot" },
        author_association: "NONE",
      };
      get(repo, n).comments.push(c);
      return structuredClone(c);
    };
    this.updateComment = async (repo, id, body) => {
      for (const pr of this.prs.values()) {
        const c = pr.comments.find((x) => x.id === id);
        if (c) {
          c.body = body;
          return structuredClone(c);
        }
      }
      throw new GitHubError(404, "no comment");
    };
    this.react = async () => undefined;
    this.listFiles = async (repo, n) => structuredClone(get(repo, n).files);
    this.setLabel = async (repo, n, label) => {
      const pr = get(repo, n);
      pr.pull.labels = pr.pull.labels.filter((l) => !l.name.startsWith("patchbond:"));
      if (label) pr.pull.labels.push({ name: label });
    };
    this.ciStatus = async (repo, sha) => {
      const pr = [...this.prs.values()].find((p) => p.pull.head.sha === sha && p.pull.html_url.includes(repo));
      return structuredClone(pr?.ci ?? { state: "none", failing: [], pending: [] });
    };
    this.snapshot = async (repo, sha) => {
      const pr = [...this.prs.values()].find((p) => p.pull.head.sha === sha && p.pull.html_url.includes(repo));
      if (!pr) throw new GitHubError(404, "no snapshot");
      return pr.snapshot;
    };
    this.searchOpenPrs = async (q) => {
      const repo = /repo:(\S+)/.exec(q)?.[1] ?? "";
      const label = /label:"([^"]+)"/.exec(q)?.[1];
      const items = [...this.prs.entries()]
        .filter(([k, p]) => k.startsWith(`${repo}#`) && p.pull.state === "open" && (!label || p.pull.labels.some((l) => l.name === label)))
        .map(([, p]) => ({ number: p.pull.number, repository_url: `https://api.github.com/repos/${repo}`, created_at: p.pull.created_at, labels: p.pull.labels }));
      return { items };
    };
  }

  openPr(
    repo: string,
    p: {
      number: number;
      title: string;
      body?: string;
      author: string;
      association?: string;
      headSha: string;
      files: ChangedFile[];
      snapshot: RepoSnapshot;
      ci?: CiStatus;
    },
  ): Pull {
    const pull: Pull = {
      number: p.number,
      state: "open",
      merged: false,
      title: p.title,
      body: p.body ?? "",
      user: { login: p.author, type: "User" },
      author_association: p.association ?? "NONE",
      head: { sha: p.headSha },
      html_url: `https://github.com/${repo}/pull/${p.number}`,
      created_at: new Date().toISOString(),
      labels: [],
    };
    this.prs.set(`${repo}#${p.number}`, {
      pull,
      files: p.files,
      ci: p.ci ?? { state: "success", failing: [], pending: [] },
      snapshot: p.snapshot,
      comments: [],
    });
    return structuredClone(pull);
  }

  /** A human comments on a PR. */
  comment(repo: string, n: number, login: string, body: string, association = "NONE"): IssueComment {
    const pr = this.prs.get(`${repo}#${n}`)!;
    const c: IssueComment = {
      id: this.nextId++,
      body,
      html_url: `https://github.com/${repo}/pull/${n}#issuecomment-${this.nextId}`,
      created_at: new Date().toISOString(),
      user: { login, type: "User" },
      author_association: association,
    };
    pr.comments.push(c);
    return structuredClone(c);
  }

  setCi(repo: string, n: number, ci: CiStatus) {
    this.prs.get(`${repo}#${n}`)!.ci = ci;
  }

  merge(repo: string, n: number): Pull {
    const pr = this.prs.get(`${repo}#${n}`)!;
    pr.pull.state = "closed";
    pr.pull.merged = true;
    return structuredClone(pr.pull);
  }

  pr(repo: string, n: number) {
    return this.prs.get(`${repo}#${n}`)!;
  }
}
