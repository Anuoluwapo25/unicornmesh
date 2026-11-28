import { after } from "next/server";
import { REPO_RE, errorResponse, getBot } from "@/lib/patchbond-server";

export const maxDuration = 300;

/** The contributor's bond landed: update the PR and start the review in the background. */
export async function POST(req: Request) {
  try {
    const { repo, pr } = await req.json();
    if (!REPO_RE.test(repo) || !Number.isInteger(pr) || pr <= 0) return Response.json({ error: "Invalid pull request." }, { status: 400 });
    const bot = getBot();
    const policy = await bot.policyFor(repo);
    const bond = policy && (await bot.bondFor(policy, pr));
    if (!bond) return Response.json({ error: "No bond found for this pull request yet." }, { status: 404 });
    after(async () => {
      try {
        console.log(repo, pr, await bot.confirmBond(repo, pr));
      } catch (e) {
        console.error("patchbond confirm", repo, pr, e);
      }
    });
    return Response.json({ ok: true, bond: bond.address.toBase58() });
  } catch (e) {
    return errorResponse(e);
  }
}
