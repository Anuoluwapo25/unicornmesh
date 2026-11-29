/**
 * Server-only: builds the PatchBond bot from environment variables.
 * Never import this from a client component; it holds the checker key.
 */
import Anthropic from "@anthropic-ai/sdk";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { Connection, Keypair } from "@solana/web3.js";
import { UnicornMeshClient } from "@unicornmesh/sdk";
import { BotError, GitHub, PatchBondBot, reportSinkFromEnv } from "@unicornmesh/patchbond";

import { PROGRAM_ID, RPC_URL, explorerUrl } from "./config";

let bot: PatchBondBot | null = null;

export function patchbondConfigured() {
  return Boolean(process.env.PATCHBOND_CHECKER_SECRET_KEY && process.env.PATCHBOND_GITHUB_TOKEN);
}

let serverClient: { client: UnicornMeshClient; checker: Keypair } | null = null;

/** Server-signing client for x402 grant funding. Needs only the checker key, not GitHub. */
export function getServerClient() {
  if (serverClient) return serverClient;
  const secret = process.env.PATCHBOND_CHECKER_SECRET_KEY;
  if (!secret) throw new BotError(503, "x402 payments are not configured on this deployment.");
  const checker = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(secret)));
  const client = new UnicornMeshClient(new AnchorProvider(new Connection(RPC_URL, "confirmed"), new Wallet(checker), { commitment: "confirmed" }), PROGRAM_ID);
  serverClient = { client, checker };
  return serverClient;
}

export function getBot(): PatchBondBot {
  if (bot) return bot;
  const secret = process.env.PATCHBOND_CHECKER_SECRET_KEY;
  const token = process.env.PATCHBOND_GITHUB_TOKEN;
  if (!secret || !token) throw new BotError(503, "PatchBond is not configured on this deployment.");
  const checker = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(secret)));
  const connection = new Connection(RPC_URL, "confirmed");
  const client = new UnicornMeshClient(new AnchorProvider(connection, new Wallet(checker), { commitment: "confirmed" }), PROGRAM_ID);
  bot = new PatchBondBot({
    github: new GitHub(token),
    client,
    checker,
    // AI claim review runs only when a key is configured; without it the objective checks still run.
    anthropic: process.env.ANTHROPIC_API_KEY ? new Anthropic() : null,
    publicUrl: (process.env.PATCHBOND_PUBLIC_URL ?? "http://localhost:3000").replace(/\/$/, ""),
    explorer: explorerUrl,
    // Full signed reports go to Supabase when it's configured; the chain keeps the hash.
    onReport: reportSinkFromEnv(),
  });
  return bot;
}

/** Maps errors to JSON responses without leaking internals. */
export function errorResponse(e: unknown) {
  if (e instanceof BotError) return Response.json({ error: e.message, ...e.extra }, { status: e.status });
  console.error("patchbond", e);
  return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}

export const REPO_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
