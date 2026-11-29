import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { UnicornMeshClient, type BondPolicyView, type BondView } from "@unicornmesh/sdk";
import { REQUEST_MARKER, VERDICT_MARKER, parseComment, verifyReport, type Report } from "@unicornmesh/patchbond";
import { PROGRAM_ID, RPC_URL } from "@/lib/config";
import { REPO_RE, errorResponse, getBot, patchbondConfigured } from "@/lib/patchbond-server";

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
    // Without the GitHub bot (or for a PR GitHub doesn't know, like the simulated demo PRs),
    // the page still works from what's public: the bond on Solana and the signed report in Supabase.
    if (!patchbondConfigured()) return Response.json(await fromChain(repo, pr));
    const bot = getBot();
    const gh = await Promise.all([bot.cfg.github.getPull(repo, pr), bot.cfg.github.listComments(repo, pr)]).catch(() => null);
    if (!gh) return Response.json(await fromChain(repo, pr));
    const [[pull, comments], policy] = await Promise.all([gh, bot.policyFor(repo)]);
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
      policy: policyJson(policy),
      bond: bondJson(bond),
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

const policyJson = (policy: BondPolicyView | null) =>
  policy && {
    address: policy.address.toBase58(),
    maintainer: policy.maintainer.toBase58(),
    checker: policy.checker.toBase58(),
    mint: policy.mint.toBase58(),
    decisionWindowSecs: policy.decisionWindowSecs,
    active: policy.active,
    openBonds: policy.openBonds,
  };

const bondJson = (bond: BondView | null) =>
  bond && {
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
  };

const normRepo = (url: string) =>
  url.trim().toLowerCase().replace(/^https?:\/\/(www\.)?github\.com\//, "").replace(/\.git$/, "").replace(/\/+$/, "");

/** Read-only view of a PR built from Solana (bond and policy) and Supabase (the signed report). No keys needed. */
async function fromChain(repo: string, pr: number) {
  // Reads only: the wallet never signs anything.
  const client = new UnicornMeshClient(new AnchorProvider(new Connection(RPC_URL, "confirmed"), new Wallet(Keypair.generate()), { commitment: "confirmed" }), PROGRAM_ID);
  const [policies, projects] = await Promise.all([client.fetchBondPolicies(), client.fetchProjects()]);
  const repoOf = new Map(projects.map((p) => [p.address.toBase58(), normRepo(p.repoUrl)]));
  const matching = policies.filter((p) => repoOf.get(p.project.toBase58()) === normRepo(repo));
  // A repo can have more than one policy (e.g. demo runs); show the most recent bond for this PR.
  const found = (await Promise.all(matching.map(async (policy) => ({ policy, bond: await client.fetchBond(client.bondPda(policy.address, pr)) }))))
    .filter((x): x is { policy: BondPolicyView; bond: BondView } => !!x.bond)
    .sort((a, b) => b.bond.openedAt - a.bond.openedAt)[0];
  if (!found) return { error: `No bond for ${repo}#${pr} on this network.` };
  const { policy, bond } = found;

  const row = await savedReport(bond.address.toBase58());
  const report = row ? (JSON.parse(row.report_json) as Report) : null;
  return {
    pull: {
      number: pr,
      title: `Pull request #${pr}`,
      url: bond.prUrl,
      author: report?.author ?? "contributor",
      state: bond.status === "open" ? "open" : "closed",
      merged: false,
      headSha: report?.headSha ?? "",
    },
    policy: policyJson(policy),
    bond: bondJson(bond),
    linkedWallet: bond.contributor.toBase58(),
    quote: null,
    requested: true,
    report: row ? { json: row.report_json, signature: row.signature, commentUrl: bond.verdictUri } : null,
    verification: row ? verifyReport(row.report_json, row.signature, bond.verdictHash) : null,
    source: "chain",
  };
}

async function savedReport(bond: string): Promise<{ report_json: string; signature: string } | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  const res = await fetch(`${url}/rest/v1/patchbond_reports?bond=eq.${encodeURIComponent(bond)}&select=report_json,signature`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    cache: "no-store",
  }).catch(() => null);
  const rows = res?.ok ? ((await res.json()) as { report_json: string; signature: string }[]) : [];
  return rows[0] ?? null;
}
