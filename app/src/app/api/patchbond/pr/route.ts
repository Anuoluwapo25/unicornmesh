import { PublicKey } from "@solana/web3.js";
import { REQUEST_MARKER, VERDICT_MARKER, parseComment, verifyReport } from "@unicornmesh/patchbond";
import { REPO_RE, errorResponse, getBot } from "@/lib/patchbond-server";

/**
 * Everything the bond page needs about one PR: the PR, its policy, the bond,
 * the contributor's quote, and an independent verification of the signed
 * verdict comment against the hash stored on-chain.
 */
export async function GET(req: Request) {
  // Read the request outside the try block: Next must see request access to keep this route dynamic.
  const url = new URL(req.url);
  try {
    const repo = url.searchParams.get("repo") ?? "";
    const pr = Number(url.searchParams.get("pr"));
    if (!REPO_RE.test(repo) || !Number.isInteger(pr) || pr <= 0) return Response.json({ error: "Invalid pull request." }, { status: 400 });
    const bot = getBot();
    const [pull, comments, policy] = await Promise.all([bot.cfg.github.getPull(repo, pr), bot.cfg.github.listComments(repo, pr), bot.policyFor(repo)]);
    const bond = policy ? await bot.bondFor(policy, pr) : null;
    const linked = bot.linkedWallet(pull, comments);
    const walletParam = url.searchParams.get("wallet");
    let quoteFor: PublicKey | null = linked;
    try {
      if (walletParam) quoteFor = new PublicKey(walletParam);
    } catch {}
    const quote = policy ? await bot.cfg.client.quoteBond(policy.address, quoteFor ?? PublicKey.default) : null;

    const verdictComment = comments.find((c) => c.body.startsWith(VERDICT_MARKER));
    const parsed = verdictComment ? parseComment(verdictComment.body) : null;
    const verification = parsed && bond ? verifyReport(parsed.json, parsed.signature, bond.verdictHash) : null;

    return Response.json({
      pull: { number: pull.number, title: pull.title, url: pull.html_url, author: pull.user.login, state: pull.state, merged: pull.merged, headSha: pull.head.sha },
      policy: policy && {
        address: policy.address.toBase58(),
        maintainer: policy.maintainer.toBase58(),
        checker: policy.checker.toBase58(),
        mint: policy.mint.toBase58(),
        decisionWindowSecs: policy.decisionWindowSecs,
        active: policy.active,
        openBonds: policy.openBonds,
      },
      bond: bond && {
        address: bond.address.toBase58(),
        contributor: bond.contributor.toBase58(),
        amount: bond.amount.toString(),
        status: bond.status,
        verdict: bond.verdict,
        verdictUri: bond.verdictUri,
        verdictHash: Buffer.from(bond.verdictHash).toString("hex"),
        verdictCount: bond.verdictCount,
        verdictCountAtDispute: bond.verdictCountAtDispute,
        disputed: bond.disputed,
        decisionNote: bond.decisionNote,
        openedAt: bond.openedAt,
        decisionDeadline: bond.decisionDeadline,
        closedAt: bond.closedAt,
      },
      linkedWallet: linked?.toBase58() ?? null,
      quote: quote?.toString() ?? null,
      requested: comments.some((c) => c.body.startsWith(REQUEST_MARKER)),
      report: parsed ? { json: parsed.json, signature: parsed.signature, commentUrl: verdictComment!.html_url } : null,
      verification,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
