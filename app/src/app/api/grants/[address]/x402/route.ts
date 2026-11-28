import { after, type NextRequest } from "next/server";
import { SOLANA_NETWORKS, createBondPaymentServer, createX402GrantFundingHandler } from "@unicornmesh/patchbond";
import { CLUSTER, RPC_URL } from "@/lib/config";
import { errorResponse, getServerClient } from "@/lib/patchbond-server";

export const maxDuration = 300;

/**
 * x402: fund a grant with one HTTP request.
 *
 *   GET /api/grants/{address}/x402?amount=<USDC>
 *
 * Unpaid → 402 with the grant's own escrow address and the amount.
 * Paid → the escrow moves into the grant under the configuration quoted
 * (milestones and payment splits are locked), and on each approved
 * milestone every recipient is paid to their own wallet.
 */
const network = CLUSTER === "mainnet-beta" ? SOLANA_NETWORKS.mainnet : SOLANA_NETWORKS.devnet;
let handler: Promise<(req: NextRequest) => Promise<Response>> | null = null;

export async function GET(req: NextRequest) {
  try {
    if (!handler) {
      const { client, checker } = getServerClient();
      handler = createBondPaymentServer(checker, { network, rpcUrl: RPC_URL }).then((server) =>
        createX402GrantFundingHandler(client, server, {
          network,
          onPaid: (work) =>
            after(async () => {
              try {
                console.log("x402 grant funding", await work());
              } catch (e) {
                console.error("x402 grant funding", e);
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
