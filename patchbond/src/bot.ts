/**
 * The PatchBond bot: turns GitHub events into bond requests, reviews and
 * on-chain verdicts.
 *
 * The bot holds the policy's *checker* key. On-chain, that key can co-sign new
 * bonds, record verdicts and refund a bond after a Pass. It cannot forfeit a
 * bond: forfeits need the maintainer's own wallet, on the bond page.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { PublicKey, Transaction, type Keypair } from "@solana/web3.js";
import { UnicornMeshClient, fromBaseUnits, type BondPolicyView, type BondView } from "@unicornmesh/sdk";

import { runChecks, type PullRequestInput } from "./engine";
import { GitHub, LABELS, type IssueComment, type Pull } from "./github";
import { buildReport, parseComment, renderComment, signReport, VERDICT_MARKER, type Report, type SignedReport } from "./report";
import type { ReportSink } from "./store";

export const REQUEST_MARKER = "<!-- patchbond:request -->";
export const PAYMENT_WINDOW_HOURS = 24;
const MAINTAINER_ROLES = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

export interface BotConfig {
  github: GitHub;
  /** Client whose wallet is the checker key. */
  client: UnicornMeshClient;
  checker: Keypair;
  anthropic: Anthropic | null;
  /** Public URL of the UnicornMesh app, e.g. https://unicornmesh.app */
  publicUrl: string;
  explorer: (kind: "tx" | "address", value: string) => string;
  /** Optional: where full signed reports are saved (e.g. Supabase). Failures never block a verdict. */
  onReport?: ReportSink | null;
}

export type Outcome = { action: string; detail?: string };

const normRepo = (url: string) =>
  url
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(www\.)?github\.com\//, "")
    .replace(/\.git$/, "")
    .replace(/\/+$/, "");

export const parseCommand = (body: string) => {
  const m = /^\s*\/patchbond\s+(wallet|waive|recheck|dispute|forfeit|help)\b(.*)$/im.exec(body);
  return m ? { cmd: m[1].toLowerCase(), arg: m[2].trim() } : null;
};

export class PatchBondBot {
  private policyCache: { at: number; byRepo: Map<string, BondPolicyView> } | null = null;

  constructor(readonly cfg: BotConfig) {}

  private get gh() {
    return this.cfg.github;
  }
  private get client() {
    return this.cfg.client;
  }
  private link = (repo: string, n: number, wallet?: string) =>
    `${this.cfg.publicUrl}/bond/${repo}/${n}${wallet ? `?wallet=${wallet}` : ""}`;

  // ───────────────────────── Lookups ─────────────────────────

  /** The bond policy whose ProjectProfile repo URL is this repo and whose checker is this bot. */
  async policyFor(repo: string): Promise<BondPolicyView | null> {
    if (!this.policyCache || Date.now() - this.policyCache.at > 60_000) {
      const byRepo = new Map<string, BondPolicyView>();
      const mine = (await this.client.fetchBondPolicies()).filter((p) => p.checker.equals(this.cfg.checker.publicKey));
      for (const p of mine) {
        const profile = await this.client.program.account.projectProfile.fetchNullable(p.project);
        if (profile) byRepo.set(normRepo(profile.repoUrl), p);
      }
      this.policyCache = { at: Date.now(), byRepo };
    }
    return this.policyCache.byRepo.get(normRepo(repo)) ?? null;
  }

  async bondFor(policy: BondPolicyView, n: number): Promise<BondView | null> {
    return this.client.fetchBond(this.client.bondPda(policy.address, n));
  }

  /** Why this PR needs no bond, or null if it does. */
  async exemption(repo: string, pull: Pull): Promise<string | null> {
    if (pull.user.type === "Bot") return "opened by a bot";
    if (MAINTAINER_ROLES.has(pull.author_association)) return `author is a repository ${pull.author_association.toLowerCase()}`;
    if (pull.author_association === "CONTRIBUTOR") return "author has contributed to this repository before";
    if (pull.labels.some((l) => l.name === LABELS.exempt)) return "waived by a maintainer";
    for (const m of (pull.body ?? "").matchAll(/\b(?:fix(?:es|ed)?|close[sd]?|resolve[sd]?)\s+#(\d+)/gi)) {
      const issue = await this.gh.getIssue(repo, Number(m[1])).catch(() => null);
      if (issue && !issue.pull_request && issue.assignees.some((a) => a.login === pull.user.login)) {
        return `author is assigned to #${m[1]}`;
      }
    }
    return null;
  }

  /** The wallet the PR author linked with `/patchbond wallet <address>` (latest wins). */
  linkedWallet(pull: Pull, comments: IssueComment[]): PublicKey | null {
    for (const c of [...comments].reverse()) {
      if (c.user.login !== pull.user.login) continue;
      const cmd = parseCommand(c.body);
      if (cmd?.cmd !== "wallet") continue;
      try {
        return new PublicKey(cmd.arg.split(/\s+/)[0]);
      } catch {
        continue;
      }
    }
    return null;
  }

  private async upsert(repo: string, n: number, marker: string, body: string, comments?: IssueComment[]) {
    const list = comments ?? (await this.gh.listComments(repo, n));
    const mine = list.find((c) => c.body.startsWith(marker));
    return mine ? this.gh.updateComment(repo, mine.id, body) : this.gh.createComment(repo, n, body);
  }

  // ───────────────────────── Bond request ─────────────────────────

  private requestBody(repo: string, pull: Pull, policy: BondPolicyView, quote: bigint, note?: string) {
    const days = Math.round(policy.decisionWindowSecs / 86_400);
    return [
      REQUEST_MARKER,
      `### 🔒 PatchBond: a refundable bond is needed`,
      "",
      `Thanks for the PR, @${pull.user.login}. This repository asks for a small **refundable** bond on pull requests nobody asked for. It keeps the maintainers' review time for real work.`,
      "",
      `**Your bond: ${fromBaseUnits(quote)} USDC.** Real work gets every cent back.`,
      "",
      `1. Comment \`/patchbond wallet <your Solana address>\` on this PR (it proves the wallet is yours).`,
      `2. Open **[the bond page](${this.link(repo, pull.number)})**, connect that wallet and post the bond. You need no SOL; the bot pays the fees.`,
      "",
      `**AI agents** can pay with one HTTP call over [x402](https://x402.org): \`GET ${this.cfg.publicUrl}/api/patchbond/x402/${repo}/${pull.number}?wallet=<address>\` (after step 1).`,
      "",
      `If no bond is posted within ${PAYMENT_WINDOW_HOURS} hours, this PR will be closed. You can reopen it later.`,
      "",
      "<details><summary>How the money works</summary>",
      "",
      "- Automated checks run on your change and post a signed verdict here. They look at CI, imports and calls to code that does not exist, and whether the change does what the PR claims.",
      "- **Pass** or merged: refunded to you automatically.",
      "- **Unsure**: a maintainer decides.",
      `- **Slop**: only a maintainer can forfeit the bond, only with a written reason, and you can dispute it once. If nobody decides within ${days} days, it is refunded.`,
      "- Refunds lower your future bonds on every repository that uses PatchBond. Flooding a repository raises them.",
      "</details>",
      note ? `\n${note}` : "",
    ].join("\n");
  }

  async onPullOpened(repo: string, pull: Pull): Promise<Outcome> {
    if (pull.state !== "open") return { action: "ignored", detail: "not open" };
    const policy = await this.policyFor(repo);
    if (!policy) return { action: "ignored", detail: "repository has no bond policy for this bot" };
    if (!policy.active) return { action: "ignored", detail: "policy paused" };
    const bond = await this.bondFor(policy, pull.number);
    if (bond) return this.review(repo, pull, { policy, bond });

    const exempt = await this.exemption(repo, pull);
    if (exempt) {
      await this.gh.setLabel(repo, pull.number, LABELS.exempt, pull.labels);
      return { action: "exempt", detail: exempt };
    }
    const quote = await this.client.quoteBond(policy.address, PublicKey.default);
    await this.upsert(repo, pull.number, REQUEST_MARKER, this.requestBody(repo, pull, policy, quote));
    await this.gh.setLabel(repo, pull.number, LABELS.awaiting, pull.labels);
    return { action: "requested", detail: `${fromBaseUnits(quote)} USDC` };
  }

  // ───────────────────────── Payment ─────────────────────────

  /**
   * Builds the open_bond transaction for the PR author's linked wallet, fee-
   * paid and co-signed by the checker. The contributor's wallet adds the last
   * signature. Changing anything in the transaction invalidates our signature.
   */
  async prepareBond(repo: string, n: number, wallet: PublicKey) {
    const pull = await this.gh.getPull(repo, n);
    if (pull.state !== "open") throw new BotError(409, "This pull request is not open.");
    const policy = await this.policyFor(repo);
    if (!policy?.active) throw new BotError(404, "This repository is not using PatchBond.");
    if (await this.bondFor(policy, n)) throw new BotError(409, "This pull request already has a bond.");
    const linked = this.linkedWallet(pull, await this.gh.listComments(repo, n));
    if (!linked || !linked.equals(wallet)) {
      throw new BotError(403, `Comment \`/patchbond wallet ${wallet.toBase58()}\` on the pull request first, from @${pull.user.login}.`, {
        command: `/patchbond wallet ${wallet.toBase58()}`,
      });
    }
    const quote = await this.client.quoteBond(policy.address, wallet);
    const { ix, bond } = await this.client.openBondIx({
      policy: policy.address,
      contributor: wallet,
      checker: this.cfg.checker.publicKey,
      prNumber: n,
      prUrl: pull.html_url,
      headSha: pull.head.sha,
      maxPrice: quote,
    });
    const { blockhash, lastValidBlockHeight } = await this.client.connection.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: this.cfg.checker.publicKey, blockhash, lastValidBlockHeight }).add(ix);
    tx.partialSign(this.cfg.checker);
    return {
      transaction: tx.serialize({ requireAllSignatures: false }).toString("base64"),
      bond: bond.toBase58(),
      amount: quote.toString(),
      amountUsdc: fromBaseUnits(quote),
      author: pull.user.login,
      title: pull.title,
    };
  }

  /**
   * x402 terms for a bond: same checks as `prepareBond` (open PR, policy, the
   * PR author linked this wallet, no bond yet), then the payer's deposit
   * address and exact price. Creates the deposit token account if needed,
   * because an x402 payment can only pay into an existing account.
   */
  async x402Terms(repo: string, n: number, wallet: PublicKey) {
    const pull = await this.gh.getPull(repo, n);
    if (pull.state !== "open") throw new BotError(409, "This pull request is not open.");
    const policy = await this.policyFor(repo);
    if (!policy?.active) throw new BotError(404, "This repository is not using PatchBond.");
    if (await this.bondFor(policy, n)) throw new BotError(409, "This pull request already has a bond.");
    const linked = this.linkedWallet(pull, await this.gh.listComments(repo, n));
    if (!linked || !linked.equals(wallet)) {
      throw new BotError(403, `Comment \`/patchbond wallet ${wallet.toBase58()}\` on the pull request first, from @${pull.user.login}.`, {
        command: `/patchbond wallet ${wallet.toBase58()}`,
      });
    }
    const quote = await this.client.quoteBond(policy.address, wallet);
    const { authority } = this.client.depositAddresses(policy.address, policy.mint, n, wallet);
    await this.client.send([this.client.createDepositAccountIx(policy.address, policy.mint, n, wallet)]);
    return {
      payTo: authority.toBase58(),
      mint: policy.mint.toBase58(),
      amount: quote.toString(),
      bond: this.client.bondPda(policy.address, n).toBase58(),
    };
  }

  /**
   * After an x402 payment settles: open the bond from the deposit (the program
   * binds it to the payer), then mark the PR and run the checks.
   */
  async openFromDeposit(repo: string, n: number, wallet: PublicKey, waitMs = 60_000): Promise<Outcome> {
    const pull = await this.gh.getPull(repo, n);
    const policy = await this.policyFor(repo);
    if (!policy) throw new BotError(404, "This repository is not using PatchBond.");
    const { token } = this.client.depositAddresses(policy.address, policy.mint, n, wallet);
    const quote = await this.client.quoteBond(policy.address, wallet);
    for (const start = Date.now(); ; ) {
      const bal = await this.client.connection.getTokenAccountBalance(token, "confirmed").catch(() => null);
      if (bal && BigInt(bal.value.amount) >= quote) break;
      if (Date.now() - start > waitMs) throw new BotError(408, "The payment has not arrived yet. It stays safe in the deposit and can be reclaimed.");
      await new Promise((r) => setTimeout(r, 1500));
    }
    const { ixs } = await this.client.openBondFromDepositIx({
      policy: policy.address,
      contributor: wallet,
      prNumber: n,
      prUrl: pull.html_url,
      headSha: pull.head.sha,
      maxPrice: BigInt((await this.client.connection.getTokenAccountBalance(token, "confirmed")).value.amount),
    });
    await this.client.send(ixs);
    return this.confirmBond(repo, n);
  }

  /** Called after the contributor's transaction lands: marks the PR and starts the review. */
  async confirmBond(repo: string, n: number): Promise<Outcome> {
    const pull = await this.gh.getPull(repo, n);
    const policy = await this.policyFor(repo);
    const bond = policy && (await this.bondFor(policy, n));
    if (!policy || !bond) throw new BotError(404, "No bond found for this pull request yet.");
    const comments = await this.gh.listComments(repo, n);
    const req = comments.find((c) => c.body.startsWith(REQUEST_MARKER));
    if (req) {
      await this.gh.updateComment(
        repo,
        req.id,
        `${REQUEST_MARKER}\n### 🔒 PatchBond: bond received\n\n@${pull.user.login} posted **${fromBaseUnits(bond.amount)} USDC** ([on-chain](${this.cfg.explorer("address", bond.address.toBase58())})). Checks are running; the verdict will appear below.`,
      );
    }
    await this.gh.setLabel(repo, n, LABELS.bonded, pull.labels);
    return this.review(repo, pull, { policy, bond, comments });
  }

  // ───────────────────────── Review ─────────────────────────

  async review(
    repo: string,
    pull: Pull,
    ctx: { policy: BondPolicyView; bond: BondView; comments?: IssueComment[]; force?: boolean },
  ): Promise<Outcome> {
    const { bond } = ctx;
    if (bond.status !== "open") return { action: "ignored", detail: `bond already ${bond.status}` };
    const comments = ctx.comments ?? (await this.gh.listComments(repo, pull.number));
    const prior = comments.find((c) => c.body.startsWith(VERDICT_MARKER));
    if (!ctx.force && prior && bond.verdict !== "none") {
      const parsed = parseComment(prior.body);
      if (parsed && (JSON.parse(parsed.json) as Report).headSha === pull.head.sha) {
        return { action: "ignored", detail: "already reviewed this commit" };
      }
    }

    const input: PullRequestInput = await this.gh.prInput(repo, pull);
    if (input.ci.state === "pending") {
      await this.gh.setLabel(repo, pull.number, LABELS.bonded, pull.labels);
      return { action: "waiting", detail: `CI running: ${input.ci.pending.join(", ")}` };
    }
    const snapshot = await this.gh.snapshot(repo, pull.head.sha);
    const result = await runChecks(input, snapshot, { anthropic: this.cfg.anthropic });
    if (result.decision === "wait" || !result.verdict) return { action: "waiting" };

    const signed = signReport(buildReport(input, result, bond.address, this.cfg.checker.publicKey), this.cfg.checker);
    const links = {
      bondUrl: this.cfg.explorer("address", bond.address.toBase58()),
      verifyUrl: `${this.cfg.publicUrl}/bond/${repo}/${pull.number}#verify`,
    };
    const comment = await this.upsert(repo, pull.number, VERDICT_MARKER, renderComment(signed, links), comments);

    const ixs = [await this.client.recordVerdictIx(bond.address, result.verdict, signed.hash, comment.html_url)];
    if (result.verdict === "pass") ixs.push(...(await this.client.refundBondIxs(bond.address)));
    const [sig] = await this.client.send(ixs);
    await this.gh.updateComment(repo, comment.id, renderComment(signed, { ...links, txUrl: this.cfg.explorer("tx", sig) }));
    await this.gh.setLabel(repo, pull.number, LABELS[result.verdict], pull.labels);
    await this.saveReport(signed, bond);
    return { action: `verdict:${result.verdict}`, detail: sig };
  }

  /** A maintainer merged or waived: the bot records Pass and refunds (the only money it can move). */
  private async refundAsPass(repo: string, pull: Pull, bond: BondView, why: string): Promise<Outcome> {
    const report = {
      schema: "patchbond.report/v1" as const,
      repo,
      pr: pull.number,
      headSha: pull.head.sha,
      author: pull.user.login,
      bond: bond.address.toBase58(),
      checker: this.cfg.checker.publicKey.toBase58(),
      verdict: "pass" as const,
      findings: [],
      checks: [{ id: "maintainer", status: "ran" as const, note: why }],
      model: null,
      createdAt: new Date().toISOString(),
    };
    const signed = signReport(report, this.cfg.checker);
    const links = { bondUrl: this.cfg.explorer("address", bond.address.toBase58()), verifyUrl: `${this.cfg.publicUrl}/bond/${repo}/${pull.number}#verify` };
    const comment = await this.upsert(repo, pull.number, VERDICT_MARKER, renderComment(signed, links));
    const [sig] = await this.client.send([
      await this.client.recordVerdictIx(bond.address, "pass", signed.hash, comment.html_url),
      ...(await this.client.refundBondIxs(bond.address)),
    ]);
    await this.gh.updateComment(repo, comment.id, renderComment(signed, { ...links, txUrl: this.cfg.explorer("tx", sig) }));
    await this.gh.setLabel(repo, pull.number, LABELS.pass, pull.labels);
    await this.saveReport(signed, bond);
    return { action: "refunded", detail: why };
  }

  /** Runs after the verdict is on-chain, so the saved hash always matches the bond. */
  private async saveReport(signed: SignedReport, bond: BondView) {
    if (!this.cfg.onReport) return;
    try {
      await this.cfg.onReport({ signed, prUrl: bond.prUrl, contributor: bond.contributor });
    } catch (e) {
      console.warn("patchbond: report not saved:", e instanceof Error ? e.message : e);
    }
  }

  async onPullClosed(repo: string, pull: Pull): Promise<Outcome> {
    const policy = await this.policyFor(repo);
    const bond = policy && (await this.bondFor(policy, pull.number));
    if (!bond || bond.status !== "open") return { action: "ignored" };
    if (pull.merged) return this.refundAsPass(repo, pull, bond, "merged by a maintainer");
    return { action: "ignored", detail: "closed without merging: the maintainer decides, or it refunds at the deadline" };
  }

  /** The contributor disputed on-chain: re-run every check from scratch so forfeit is unblocked only by a fresh verdict. */
  async onDisputed(repo: string, n: number): Promise<Outcome> {
    const policy = await this.policyFor(repo);
    const bond = policy && (await this.bondFor(policy, n));
    if (!policy || !bond || bond.status !== "open") throw new BotError(404, "No open bond for this pull request.");
    if (!bond.disputed || bond.verdictCount > bond.verdictCountAtDispute) throw new BotError(409, "There is no pending dispute to review.");
    const pull = await this.gh.getPull(repo, n);
    await this.gh.createComment(repo, n, `@${pull.user.login} disputed the verdict on-chain. Running every check again from scratch; forfeit stays blocked until the new verdict is recorded.`);
    return this.review(repo, pull, { policy, bond, force: true });
  }

  // ───────────────────────── Commands ─────────────────────────

  async onComment(repo: string, n: number, comment: IssueComment): Promise<Outcome> {
    const cmd = parseCommand(comment.body);
    if (!cmd || comment.user.type === "Bot") return { action: "ignored" };
    const pull = await this.gh.getPull(repo, n).catch(() => null);
    if (!pull) return { action: "ignored", detail: "not a pull request" };
    const policy = await this.policyFor(repo);
    if (!policy) return { action: "ignored", detail: "no policy" };
    const isAuthor = comment.user.login === pull.user.login;
    const isMaintainer = MAINTAINER_ROLES.has(comment.author_association);
    const bond = await this.bondFor(policy, n);
    const reply = (body: string) => this.gh.createComment(repo, n, `> ${comment.body.split("\n")[0]}\n\n${body}`);

    switch (cmd.cmd) {
      case "wallet": {
        if (!isAuthor) return reply(`Only @${pull.user.login} can link a wallet to this PR.`).then(() => ({ action: "rejected" }));
        const wallet = this.linkedWallet(pull, [comment]);
        if (!wallet) return reply("That is not a valid Solana address.").then(() => ({ action: "rejected" }));
        await this.gh.react(repo, comment.id, "+1");
        const quote = await this.client.quoteBond(policy.address, wallet);
        await reply(`Linked \`${wallet.toBase58()}\`. Your bond is **${fromBaseUnits(quote)} USDC**: [post it here](${this.link(repo, n, wallet.toBase58())}).`);
        return { action: "linked", detail: wallet.toBase58() };
      }
      case "waive": {
        if (!isMaintainer) return reply("Only a maintainer can waive the bond.").then(() => ({ action: "rejected" }));
        if (bond?.status === "open") return this.refundAsPass(repo, pull, bond, `waived by @${comment.user.login}`);
        await this.gh.setLabel(repo, n, LABELS.exempt, pull.labels);
        await this.upsert(repo, n, REQUEST_MARKER, `${REQUEST_MARKER}\n### 🔓 PatchBond: bond waived\n\n@${comment.user.login} waived the bond for this PR.`);
        return { action: "waived" };
      }
      case "recheck": {
        if (!isAuthor && !isMaintainer) return { action: "ignored" };
        if (bond?.status !== "open") return reply("There is no open bond to review.").then(() => ({ action: "ignored" }));
        await this.gh.react(repo, comment.id, "eyes");
        return this.review(repo, pull, { policy, bond, force: true });
      }
      case "dispute":
        await reply(
          `Disputes are signed by the contributor's wallet, so the bot cannot raise one for you. Open [the bond page](${this.link(repo, n)}), connect \`${bond?.contributor.toBase58() ?? "your wallet"}\` and press **Dispute**. A fresh review then runs and forfeit stays blocked until it finishes.`,
        );
        return { action: "explained" };
      case "forfeit":
        await reply(
          `The bot cannot take a bond. That is deliberate. The maintainer wallet \`${policy.maintainer.toBase58()}\` can forfeit it on [the bond page](${this.link(repo, n)}), only on a Slop or Unsure verdict, before the deadline, and with a written reason.`,
        );
        return { action: "explained" };
      default:
        await reply("Commands: `/patchbond wallet <address>`, `/patchbond recheck`, `/patchbond dispute`, and for maintainers `/patchbond waive` and `/patchbond forfeit`.");
        return { action: "help" };
    }
  }

  // ───────────────────────── Sweep (cron) ─────────────────────────

  /**
   * Closes PRs whose bond was not posted within the payment window, and
   * refunds bonds whose decision deadline has passed (anyone may; the bot does).
   */
  async sweep(now = Date.now()): Promise<Outcome[]> {
    const out: Outcome[] = [];
    this.policyCache = null;
    await this.policyFor("_");
    for (const [repo, policy] of this.policyCache!.byRepo) {
      const { items } = await this.gh.searchOpenPrs(`repo:${repo} is:pr is:open label:"${LABELS.awaiting}"`);
      for (const item of items) {
        if (await this.bondFor(policy, item.number)) continue;
        const req = (await this.gh.listComments(repo, item.number)).find((c) => c.body.startsWith(REQUEST_MARKER));
        const since = Date.parse(req?.created_at ?? item.created_at);
        if (now - since < PAYMENT_WINDOW_HOURS * 3_600_000) continue;
        await this.gh.createComment(repo, item.number, `Closing: no PatchBond bond was posted within ${PAYMENT_WINDOW_HOURS} hours. Post the bond and reopen whenever you are ready.`);
        await this.gh.closePull(repo, item.number);
        out.push({ action: "closed", detail: `${repo}#${item.number}` });
      }
      const nowSecs = Math.floor(now / 1000);
      for (const b of await this.client.fetchBonds(policy.address)) {
        if (b.status !== "open" || b.decisionDeadline > nowSecs) continue;
        const [sig] = await this.client.send(await this.client.refundBondIxs(b.address));
        out.push({ action: "refunded-at-deadline", detail: `${repo}#${b.prNumber} ${sig}` });
      }
    }
    return out;
  }
}

export class BotError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}
