import { PublicKey } from "@solana/web3.js";
import { REPO_RE, errorResponse, getBot } from "@/lib/patchbond-server";

/** Returns the open_bond transaction, fee-paid and co-signed by the checker, for the contributor to sign. */
export async function POST(req: Request) {
  try {
    const { repo, pr, wallet } = await req.json();
    if (!REPO_RE.test(repo) || !Number.isInteger(pr) || pr <= 0) return Response.json({ error: "Invalid pull request." }, { status: 400 });
    let key: PublicKey;
    try {
      key = new PublicKey(wallet);
    } catch {
      return Response.json({ error: "Invalid wallet address." }, { status: 400 });
    }
    return Response.json(await getBot().prepareBond(repo, pr, key));
  } catch (e) {
    return errorResponse(e);
  }
}
