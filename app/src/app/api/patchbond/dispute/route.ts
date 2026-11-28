import { after } from "next/server";
import { REPO_RE, errorResponse, getBot } from "@/lib/patchbond-server";

export const maxDuration = 300;

/** After the contributor's on-chain dispute lands: re-run the checks. The bot verifies the dispute on-chain first. */
export async function POST(req: Request) {
  try {
    const { repo, pr } = await req.json();
    if (!REPO_RE.test(repo) || !Number.isInteger(pr) || pr <= 0) return Response.json({ error: "Invalid pull request." }, { status: 400 });
    const bot = getBot();
    const policy = await bot.policyFor(repo);
    const bond = policy && (await bot.bondFor(policy, pr));
    if (!bond?.disputed || bond.verdictCount > bond.verdictCountAtDispute) return Response.json({ error: "There is no pending dispute." }, { status: 409 });
    after(async () => {
      try {
        console.log(repo, pr, await bot.onDisputed(repo, pr));
      } catch (e) {
        console.error("patchbond dispute", repo, pr, e);
      }
    });
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
