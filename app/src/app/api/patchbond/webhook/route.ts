import { after } from "next/server";
import { verifyWebhook } from "@unicornmesh/patchbond";
import { errorResponse, getBot } from "@/lib/patchbond-server";

export const maxDuration = 300;

/**
 * GitHub webhook. Subscribe to: Pull requests, Issue comments, Check suites,
 * Statuses. The signature is checked before anything else; work runs after
 * the response so GitHub's 10 s delivery timeout is never hit.
 */
export async function POST(req: Request) {
  const secret = process.env.PATCHBOND_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: "Webhook secret not configured." }, { status: 503 });
  const raw = await req.text();
  if (!verifyWebhook(secret, raw, req.headers.get("x-hub-signature-256"))) {
    return Response.json({ error: "Bad signature." }, { status: 401 });
  }
  const event = req.headers.get("x-github-event");
  const p = JSON.parse(raw);
  const repo: string | undefined = p.repository?.full_name;
  if (!repo) return Response.json({ ok: true, ignored: "no repository" });

  let bot;
  try {
    bot = getBot();
  } catch (e) {
    return errorResponse(e);
  }

  const run = async () => {
    try {
      if (event === "pull_request") {
        if (["opened", "reopened", "ready_for_review"].includes(p.action)) console.log(repo, p.number, await bot.onPullOpened(repo, p.pull_request));
        else if (p.action === "synchronize") {
          const policy = await bot.policyFor(repo);
          const bond = policy && (await bot.bondFor(policy, p.number));
          if (policy && bond) console.log(repo, p.number, await bot.review(repo, p.pull_request, { policy, bond }));
        } else if (p.action === "closed") console.log(repo, p.number, await bot.onPullClosed(repo, p.pull_request));
      } else if (event === "issue_comment" && p.action === "created" && p.issue?.pull_request) {
        console.log(repo, p.issue.number, await bot.onComment(repo, p.issue.number, p.comment));
      } else if (event === "check_suite" && p.action === "completed") {
        for (const { number } of p.check_suite.pull_requests ?? []) {
          const policy = await bot.policyFor(repo);
          const bond = policy && (await bot.bondFor(policy, number));
          if (policy && bond) console.log(repo, number, await bot.review(repo, await bot.cfg.github.getPull(repo, number), { policy, bond }));
        }
      } else if (event === "status" && p.state !== "pending") {
        const { items } = await bot.cfg.github.searchOpenPrs(`repo:${repo} is:pr is:open ${p.sha}`);
        for (const { number } of items) {
          const policy = await bot.policyFor(repo);
          const bond = policy && (await bot.bondFor(policy, number));
          if (policy && bond) console.log(repo, number, await bot.review(repo, await bot.cfg.github.getPull(repo, number), { policy, bond }));
        }
      }
    } catch (e) {
      console.error("patchbond webhook", event, repo, e);
    }
  };
  after(run);
  return Response.json({ ok: true, event });
}
