import { errorResponse, getBot } from "@/lib/patchbond-server";

export const maxDuration = 300;

/**
 * Cron: closes PRs whose bond was never posted (24 h) and refunds bonds whose
 * decision deadline passed. Call with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "Unauthorized." }, { status: 401 });
  try {
    return Response.json({ ok: true, actions: await getBot().sweep() });
  } catch (e) {
    return errorResponse(e);
  }
}
