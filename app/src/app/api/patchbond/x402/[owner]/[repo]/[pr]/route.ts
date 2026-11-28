import { after, type NextRequest } from "next/server";
import { SOLANA_NETWORKS, createBondPaymentServer, createX402BondHandler } from "@unicornmesh/patchbond";
import { CLUSTER, RPC_URL } from "@/lib/config";
import { errorResponse, getBot } from "@/lib/patchbond-server";

export const maxDuration = 300;

/**
 * x402: pay a PatchBond bond with one HTTP request (built for AI agents).
 *
 *   GET /api/patchbond/x402/{owner}/{repo}/{pr}?wallet=<payer>
 *
 * Unpaid → 402 with the exact bond and the payer's own escrow address.
 * Paid (x402 payment header) → settled by our in-process facilitator,
 * then the bond opens from the escrow and the checks run.
 */
const network = CLUSTER === "mainnet-beta" ? SOLANA_NETWORKS.mainnet : SOLANA_NETWORKS.devnet;
let handler: Promise<(req: NextRequest) => Promise<Response>> | null = null;

export async function GET(req: NextRequest) {
  try {
    if (!handler) {
      const bot = getBot();
      handler = createBondPaymentServer(bot.cfg.checker, { network, rpcUrl: RPC_URL }).then((server) =>
        createX402BondHandler(bot, server, {
          network,
          onPaid: (work) =>
            after(async () => {
              try {
                console.log("x402 bond", await work());
              } catch (e) {
                console.error("x402 bond", e);
              }
            }),
        }),
      );
      handler.catch(() => (handler = null));
    }
    return await (await handler)(req);
  } catch (e) {
    return errorResponse(e);
  }
}
