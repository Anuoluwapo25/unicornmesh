import * as anchor from "@anchor-lang/core";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { createMint, getAccount, getAssociatedTokenAddressSync, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { Keypair, LAMPORTS_PER_SOL, PublicKey, Transaction } from "@solana/web3.js";
import { expect } from "chai";

import { UnicornMeshClient, toBaseUnits } from "../sdk/src";
import { BotError, LABELS, PatchBondBot, REQUEST_MARKER, VERDICT_MARKER, parseComment, verifyReport, type ChangedFile, type RepoSnapshot } from "../patchbond/src";
import { FakeGitHub } from "../patchbond/src/fake-github";

const USDC = (n: number | string) => toBaseUnits(n);
const REPO = "acme/indexer";
const sha = (n: number) => n.toString(16).padStart(40, "0");

const baseFiles: Record<string, string> = {
  "src/config.ts": `export interface Config { port: number }\nexport function parseConfig(raw: string): Config {\n  return JSON.parse(raw);\n}\n`,
  "src/util.ts": `export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));\n`,
};
const snap = (n: number, extra: Record<string, string> = {}): RepoSnapshot => ({
  sha: sha(n),
  truncated: false,
  files: new Map(Object.entries({ ...baseFiles, ...extra })),
});
const change = (path: string, added: string[]): ChangedFile => ({
  path,
  status: "modified",
  additions: added.length,
  deletions: 0,
  patch: [`@@ -3,1 +3,${added.length + 1} @@`, " context", ...added.map((l) => `+${l}`)].join("\n"),
});
const GOOD = [change("src/config.ts", [`import { clamp } from "./util";`, `  const port = clamp(cfg.port, 1, 65535);`])];
const SLOP = [change("src/config.ts", [`  const cfg = parseConfigV2(raw, { strict: true });`])];

describe("patchbond bot (end to end, real program, fake GitHub)", () => {
  const provider = AnchorProvider.env();
  anchor.setProvider(provider);
  const connection = provider.connection;
  const payer = (provider.wallet as Wallet).payer;
  const clientFor = (kp: Keypair) => new UnicornMeshClient(new AnchorProvider(connection, new Wallet(kp), { commitment: "confirmed" }));

  const maintainerKp = Keypair.generate();
  const checkerKp = Keypair.generate();
  const treasury = Keypair.generate();
  const strangerKp = Keypair.generate();
  const spammerKp = Keypair.generate();
  const maintainer = clientFor(maintainerKp);
  const gh = new FakeGitHub();
  let bot: PatchBondBot;
  let mint: PublicKey;
  let policy: PublicKey;

  const balance = async (owner: PublicKey) => {
    try {
      return (await getAccount(connection, getAssociatedTokenAddressSync(mint, owner, true))).amount;
    } catch {
      return 0n;
    }
  };
  const comments = (n: number) => gh.pr(REPO, n).comments;
  const commentWith = (n: number, marker: string) => comments(n).find((c) => c.body.startsWith(marker));
  const labels = (n: number) => gh.pr(REPO, n).pull.labels.map((l) => l.name);
  const bond = (n: number) => maintainer.fetchBond(maintainer.bondPda(policy, n));

  /** The contributor's side of the bond page: link wallet, get the co-signed tx, add their signature, send. */
  const pay = async (kp: Keypair, n: number, login: string) => {
    await bot.onComment(REPO, n, gh.comment(REPO, n, login, `/patchbond wallet ${kp.publicKey.toBase58()}`));
    const prepared = await bot.prepareBond(REPO, n, kp.publicKey);
    const tx = Transaction.from(Buffer.from(prepared.transaction, "base64"));
    tx.partialSign(kp);
    const sig = await connection.sendRawTransaction(tx.serialize());
    await connection.confirmTransaction(sig, "confirmed");
    return { prepared, outcome: await bot.confirmBond(REPO, n) };
  };

  before(async () => {
    for (const kp of [maintainerKp, checkerKp, strangerKp, spammerKp]) {
      await connection.confirmTransaction(await connection.requestAirdrop(kp.publicKey, 2 * LAMPORTS_PER_SOL), "confirmed");
    }
    mint = await createMint(connection, payer, payer.publicKey, null, 6, undefined, { commitment: "confirmed" });
    for (const kp of [strangerKp, spammerKp]) {
      const ata = await getOrCreateAssociatedTokenAccount(connection, payer, mint, kp.publicKey, false, "confirmed", { commitment: "confirmed" });
      await mintTo(connection, payer, mint, ata.address, payer, USDC(50), [], { commitment: "confirmed" });
    }
    await maintainer.send([
      await maintainer.registerProjectIx({ name: REPO, repoUrl: `https://github.com/${REPO}`, license: "MIT", description: "indexer", fundingGoal: 0n }),
    ]);
    const r = await maintainer.createBondPolicyIx({
      mint,
      checker: checkerKp.publicKey,
      forfeitRecipient: treasury.publicKey,
      pricing: { baseAmount: USDC("0.5"), maxAmount: USDC(20), repoSurgeBps: 2500, personalSurgeBps: 5000, forfeitPenaltyBps: 10000, reputationDiscountBps: 1000, maxDiscountBps: 5000 },
    });
    await maintainer.send([r.ix]);
    policy = r.policy;
    bot = new PatchBondBot({
      github: gh,
      client: clientFor(checkerKp),
      checker: checkerKp,
      anthropic: null,
      publicUrl: "https://unicornmesh.test",
      explorer: (k, v) => `https://explorer.test/${k}/${v}`,
    });
  });

  describe("who has to post a bond", () => {
    it("finds the repo's policy from the maintainer's on-chain project profile", async () => {
      expect((await bot.policyFor("ACME/Indexer"))?.address.equals(policy)).to.eq(true);
      expect(await bot.policyFor("someone/else")).to.eq(null);
    });

    it("repository members are exempt", async () => {
      const pull = gh.openPr(REPO, { number: 1, title: "Bump deps", author: "core-dev", association: "MEMBER", headSha: sha(1), files: GOOD, snapshot: snap(1) });
      expect((await bot.onPullOpened(REPO, pull)).action).to.eq("exempt");
      expect(labels(1)).to.deep.eq([LABELS.exempt]);
      expect(comments(1)).to.have.length(0);
    });

    it("someone assigned to the linked issue is exempt", async () => {
      gh.issues.set(`${REPO}#77`, { assignees: [{ login: "helper" }] });
      const pull = gh.openPr(REPO, { number: 2, title: "Fix port parsing", body: "Fixes #77", author: "helper", headSha: sha(2), files: GOOD, snapshot: snap(2) });
      const o = await bot.onPullOpened(REPO, pull);
      expect(o.action).to.eq("exempt");
      expect(o.detail).to.include("#77");
    });

    it("an unsolicited PR from a stranger gets a bond request with a quote", async () => {
      const pull = gh.openPr(REPO, { number: 7, title: "Clamp the port in parseConfig", author: "stranger", headSha: sha(7), files: GOOD, snapshot: snap(7) });
      const o = await bot.onPullOpened(REPO, pull);
      expect(o.action).to.eq("requested");
      expect(o.detail).to.eq("0.5 USDC");
      expect(commentWith(7, REQUEST_MARKER)!.body).to.include("https://unicornmesh.test/bond/acme/indexer/7");
      expect(labels(7)).to.deep.eq([LABELS.awaiting]);
    });
  });

  describe("posting a bond", () => {
    it("refuses to prepare a bond until the PR author links the wallet", async () => {
      try {
        await bot.prepareBond(REPO, 7, strangerKp.publicKey);
        expect.fail("should refuse");
      } catch (e) {
        expect(e).to.be.instanceOf(BotError);
        expect((e as BotError).status).to.eq(403);
        expect((e as BotError).extra.command).to.eq(`/patchbond wallet ${strangerKp.publicKey.toBase58()}`);
      }
    });

    it("someone else cannot link their wallet to the author's PR", async () => {
      expect((await bot.onComment(REPO, 7, gh.comment(REPO, 7, "squatter", `/patchbond wallet ${spammerKp.publicKey.toBase58()}`))).action).to.eq("rejected");
      try {
        await bot.prepareBond(REPO, 7, spammerKp.publicKey);
        expect.fail("should refuse");
      } catch (e) {
        expect((e as BotError).status).to.eq(403);
      }
    });

    it("real work: bond posted (no SOL needed), checks pass, refunded in full, signed verdict verifies on-chain", async () => {
      const solBefore = await connection.getBalance(strangerKp.publicKey);
      const usdcBefore = await balance(strangerKp.publicKey);
      const { prepared, outcome } = await pay(strangerKp, 7, "stranger");
      expect(prepared.amountUsdc).to.eq("0.5");
      expect(outcome.action).to.eq("verdict:pass");

      const b = (await bond(7))!;
      expect(b.status).to.eq("refunded");
      expect(b.verdict).to.eq("pass");
      expect(await balance(strangerKp.publicKey)).to.eq(usdcBefore);
      expect(await connection.getBalance(strangerKp.publicKey)).to.eq(solBefore); // the bot paid every fee
      expect(labels(7)).to.deep.eq([LABELS.pass]);

      const verdict = commentWith(7, VERDICT_MARKER)!;
      expect(b.verdictUri).to.eq(verdict.html_url);
      expect(verdict.body).to.include("explorer.test/tx/");
      const parsed = parseComment(verdict.body)!;
      const v = verifyReport(parsed.json, parsed.signature, b.verdictHash);
      expect(v.ok, v.problems.join()).to.eq(true);
    });

    it("a refund lowers that contributor's next quote", async () => {
      expect(await maintainer.quoteBond(policy, strangerKp.publicKey)).to.eq(USDC("0.45"));
    });
  });

  describe("slop", () => {
    it("a hallucinated call is Slop with evidence, but the bot cannot take the bond", async () => {
      const pull = gh.openPr(REPO, { number: 8, title: "Add strict mode", author: "spammer", headSha: sha(8), files: SLOP, snapshot: snap(8) });
      await bot.onPullOpened(REPO, pull);
      const { outcome } = await pay(spammerKp, 8, "spammer");
      expect(outcome.action).to.eq("verdict:slop");
      const b = (await bond(8))!;
      expect(b.status).to.eq("open"); // still the maintainer's call
      expect(b.verdict).to.eq("slop");
      const body = commentWith(8, VERDICT_MARKER)!.body;
      expect(body).to.include("parseConfigV2");
      expect(body).to.include("src/config.ts:4");
      expect(labels(8)).to.deep.eq([LABELS.slop]);
    });

    it("/patchbond forfeit from GitHub only explains: the maintainer's wallet must sign", async () => {
      expect((await bot.onComment(REPO, 8, gh.comment(REPO, 8, "core-dev", "/patchbond forfeit", "MEMBER"))).action).to.eq("explained");
      expect((await bond(8))!.status).to.eq("open");
    });

    it("the maintainer forfeits with their own wallet and a reason", async () => {
      await maintainer.send(await maintainer.forfeitBondIxs(maintainer.bondPda(policy, 8), "calls parseConfigV2(), which does not exist"));
      expect((await bond(8))!.status).to.eq("forfeited");
      expect(await balance(treasury.publicKey)).to.eq(USDC("0.5"));
    });
  });

  describe("CI, merges and waivers", () => {
    it("waits for CI, then reviews when it finishes", async () => {
      const pull = gh.openPr(REPO, {
        number: 9,
        title: "Clamp port",
        author: "stranger",
        headSha: sha(9),
        files: GOOD,
        snapshot: snap(9),
        ci: { state: "pending", failing: [], pending: ["test"] },
      });
      await bot.onPullOpened(REPO, pull);
      const { outcome } = await pay(strangerKp, 9, "stranger");
      expect(outcome.action).to.eq("waiting");
      expect((await bond(9))!.verdict).to.eq("none");
      gh.setCi(REPO, 9, { state: "failure", failing: ["test"], pending: [] });
      const o = await bot.review(REPO, gh.pr(REPO, 9).pull, { policy: (await bot.policyFor(REPO))!, bond: (await bond(9))! });
      expect(o.action).to.eq("verdict:slop");
    });

    it("a maintainer merging the PR refunds the bond, whatever the checks said", async () => {
      const before = await balance(strangerKp.publicKey);
      const o = await bot.onPullClosed(REPO, gh.merge(REPO, 9));
      expect(o.action).to.eq("refunded");
      expect((await bond(9))!.status).to.eq("refunded");
      expect((await balance(strangerKp.publicKey)) - before).to.eq((await bond(9))!.amount);
    });

    it("only a maintainer can waive; a waived PR needs no bond", async () => {
      const pull = gh.openPr(REPO, { number: 10, title: "Docs typo", author: "newbie", headSha: sha(10), files: GOOD, snapshot: snap(10) });
      await bot.onPullOpened(REPO, pull);
      expect((await bot.onComment(REPO, 10, gh.comment(REPO, 10, "newbie", "/patchbond waive"))).action).to.eq("rejected");
      expect((await bot.onComment(REPO, 10, gh.comment(REPO, 10, "core-dev", "/patchbond waive", "OWNER"))).action).to.eq("waived");
      expect(labels(10)).to.deep.eq([LABELS.exempt]);
    });
  });

  describe("sweep", () => {
    it("closes PRs whose bond was not posted within 24 hours", async () => {
      const pull = gh.openPr(REPO, { number: 11, title: "Rewrite everything", author: "drive-by", headSha: sha(11), files: GOOD, snapshot: snap(11) });
      await bot.onPullOpened(REPO, pull);
      expect(await bot.sweep(Date.now() + 23 * 3600_000)).to.deep.eq([]);
      const out = await bot.sweep(Date.now() + 25 * 3600_000);
      expect(out.map((o) => o.detail)).to.include(`${REPO}#11`);
      expect(gh.pr(REPO, 11).pull.state).to.eq("closed");
    });

    it("refunds bonds nobody decided on before the deadline", async () => {
      // Shorten the decision window so the cluster clock can pass the deadline.
      const p = (await maintainer.fetchBondPolicy(policy))!;
      await maintainer.send([
        await maintainer.updateBondPolicyIx(policy, { checker: p.checker, forfeitRecipient: p.forfeitRecipient, pricing: p.pricing, decisionWindowSecs: 2 }),
      ]);
      const pull = gh.openPr(REPO, { number: 12, title: "Add strict mode again", author: "spammer", headSha: sha(12), files: SLOP, snapshot: snap(12) });
      await bot.onPullOpened(REPO, pull);
      await pay(spammerKp, 12, "spammer");
      const b = (await bond(12))!;
      expect(b.verdict).to.eq("slop");
      for (let i = 0; i < 60; i++) {
        const t = await connection.getBlockTime(await connection.getSlot("confirmed"));
        if (t !== null && t > b.decisionDeadline) break;
        await new Promise((r) => setTimeout(r, 500));
      }
      const out = await bot.sweep();
      expect(out.some((o) => o.action === "refunded-at-deadline")).to.eq(true);
      expect((await bond(12))!.status).to.eq("refunded");
    });
  });

  describe("tamper evidence", () => {
    it("editing the verdict comment breaks verification against the chain", async () => {
      const c = commentWith(7, VERDICT_MARKER)!;
      const parsed = parseComment(c.body.replace('"verdict":"pass"', '"verdict":"slop"'))!;
      const v = verifyReport(parsed.json, parsed.signature, (await bond(7))!.verdictHash);
      expect(v.ok).to.eq(false);
      expect(v.hashMatchesChain).to.eq(false);
    });
  });
});
