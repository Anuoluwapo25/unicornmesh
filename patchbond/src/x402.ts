/**
 * x402: let anyone (typically an AI coding agent) post a PatchBond bond with a
 * plain HTTP request, using the open x402 payment protocol.
 *
 *   GET /api/patchbond/x402/{owner}/{repo}/{pr}?wallet=<payer>
 *     → 402 Payment Required: pay {quote} USDC to {deposit address}
 *     → the client's x402 library pays and retries automatically
 *     → 200: the bond opens and the checks start
 *
 * The payment goes to a deposit address the program derives from
 * (policy, PR, payer wallet). The program only lets that money become the
 * payer's bond for that PR, or go back to the payer, so x402 adds a payment
 * rail without giving anyone (the bot included) custody of the money.
 *
 * Settlement is self-hosted: the checker key is the facilitator and pays the
 * network fee, so the payer needs no SOL and no third party sits in the path.
 */
import { createKeyPairSignerFromBytes } from "@solana/kit";
import { PublicKey, type Keypair } from "@solana/web3.js";
import { x402Facilitator } from "@x402/core/facilitator";
import { x402ResourceServer, type FacilitatorClient } from "@x402/core/server";
import { withX402 } from "@x402/next";
import { toFacilitatorSvmSigner } from "@x402/svm";
import { registerExactSvmScheme as registerFacilitatorScheme } from "@x402/svm/exact/facilitator";
import { registerExactSvmScheme as registerServerScheme } from "@x402/svm/exact/server";
import { NextResponse, type NextRequest } from "next/server";

import type { PatchBondBot } from "./bot";
import { BotError } from "./bot";

/** CAIP-2 network ids used by x402 V2. */
export const SOLANA_NETWORKS = {
  devnet: "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
  mainnet: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
} as const;
export type SolanaNetwork = (typeof SOLANA_NETWORKS)[keyof typeof SOLANA_NETWORKS];

export const X402_ROUTE = "/api/patchbond/x402/[owner]/[repo]/[pr]";

/** Parses /api/patchbond/x402/{owner}/{repo}/{pr}?wallet=… */
export function parseBondRequest(url: string): { repo: string; pr: number; wallet: PublicKey } {
  const u = new URL(url);
  const m = /\/api\/patchbond\/x402\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)\/(\d+)\/?$/.exec(u.pathname);
  if (!m) throw new BotError(400, "Expected /api/patchbond/x402/{owner}/{repo}/{pr}?wallet=<address>.");
  let wallet: PublicKey;
  try {
    wallet = new PublicKey(u.searchParams.get("wallet") ?? "");
  } catch {
    throw new BotError(400, "Add ?wallet=<your Solana address>: the wallet that pays and gets the refund.");
  }
  return { repo: `${m[1]}/${m[2]}`, pr: Number(m[3]), wallet };
}

/** A resource server whose facilitator runs in-process with the checker key as fee payer. */
export async function createBondPaymentServer(checker: Keypair, opts: { network: SolanaNetwork; rpcUrl: string }) {
  const signer = await createKeyPairSignerFromBytes(checker.secretKey);
  const facilitator = new x402Facilitator();
  registerFacilitatorScheme(facilitator, {
    signer: toFacilitatorSvmSigner(signer, { defaultRpcUrl: opts.rpcUrl }),
    networks: opts.network,
    // v0 transactions only: every Solana RPC and validator handles them; v1 is not yet universal.
    transactionVersions: [0],
  });
  const local: FacilitatorClient = {
    verify: async (payload, requirements) => {
      const result = await facilitator.verify(payload, requirements);
      // Log why a payment was refused; the HTTP response only carries the code.
      if (!result.isValid) console.warn("x402 payment refused:", result.invalidReason, (result as { invalidMessage?: string }).invalidMessage ?? "");
      return result;
    },
    settle: (payload, requirements) => facilitator.settle(payload, requirements),
    getSupported: async () => facilitator.getSupported() as Awaited<ReturnType<FacilitatorClient["getSupported"]>>,
  };
  const server = new x402ResourceServer(local);
  registerServerScheme(server, { networks: [opts.network], rpcUrl: opts.rpcUrl });
  await server.initialize();
  return server;
}

/**
 * The route handler. Unpaid requests are validated first (open PR, repository
 * uses PatchBond, wallet linked by the PR author, no bond yet), so nobody is
 * ever asked to pay for a bond that cannot open. `onPaid` runs after the
 * payment settles; the Next route passes it to `after()`.
 */
export function createX402BondHandler(
  bot: PatchBondBot,
  server: x402ResourceServer,
  opts: { network: SolanaNetwork; onPaid: (work: () => Promise<unknown>) => void },
) {
  const quotes = new Map<string, Awaited<ReturnType<PatchBondBot["x402Terms"]>>>();
  const key = (r: { repo: string; pr: number; wallet: PublicKey }) => `${r.repo}#${r.pr}:${r.wallet.toBase58()}`;
  const terms = async (url: string) => {
    const r = parseBondRequest(url);
    const k = key(r);
    if (!quotes.has(k)) quotes.set(k, await bot.x402Terms(r.repo, r.pr, r.wallet));
    return quotes.get(k)!;
  };

  const paid = withX402(
    async (req: NextRequest) => {
      const r = parseBondRequest(req.url);
      const t = await terms(req.url);
      quotes.delete(key(r));
      opts.onPaid(() => bot.openFromDeposit(r.repo, r.pr, r.wallet));
      return NextResponse.json({
        ok: true,
        message: "Bond paid. It opens once the payment settles, then the checks run and the verdict is posted on the pull request.",
        bond: t.bond,
        amount: t.amount,
      });
    },
    {
      [X402_ROUTE]: {
        accepts: {
          scheme: "exact",
          network: opts.network,
          payTo: async (ctx) => (await terms(ctx.adapter.getUrl())).payTo,
          price: async (ctx) => {
            const t = await terms(ctx.adapter.getUrl());
            return { asset: t.mint, amount: t.amount };
          },
          maxTimeoutSeconds: 120,
        },
        description: "Refundable PatchBond bond for this pull request. Real work gets every cent back.",
        mimeType: "application/json",
      },
    },
    server,
  );

  return async (req: NextRequest) => {
    try {
      // Validate before quoting a price: never ask for money that can't become a bond.
      await terms(req.url);
    } catch (e) {
      if (e instanceof BotError) return NextResponse.json({ error: e.message, ...e.extra }, { status: e.status });
      throw e;
    }
    return paid(req);
  };
}
