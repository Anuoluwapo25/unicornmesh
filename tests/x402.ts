import * as anchor from "@anchor-lang/core";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { createKeyPairSignerFromBytes } from "@solana/kit";
import { createMint, getAccount, getAssociatedTokenAddressSync, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader } from "@x402/fetch";
import { toClientSvmSigner } from "@x402/svm";
import { ExactSvmScheme } from "@x402/svm/exact/client";
import { expect } from "chai";
import { NextRequest } from "next/server";

import { UnicornMeshClient, toBaseUnits } from "../sdk/src";
import { PatchBondBot, SOLANA_NETWORKS, createBondPaymentServer, createX402BondHandler, createX402GrantFundingHandler, type ChangedFile, type RepoSnapshot } from "../patchbond/src";
import { FakeGitHub } from "../patchbond/src/fake-github";

const USDC = (n: number | string) => toBaseUnits(n);
const REPO = "acme/agentic";
const RPC = "http://127.0.0.1:8899";
// x402 identifies networks by CAIP-2 id; the local validator stands in for devnet.
const NETWORK = SOLANA_NETWORKS.devnet;
const sha = (n: number) => n.toString(16).padStart(40, "0");
const snap = (n: number): RepoSnapshot => ({
  sha: sha(n),
  truncated: false,
  files: new Map([["src/util.ts", "export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));\n"]]),
});
const GOOD: ChangedFile[] = [
  { path: "src/util.ts", status: "modified", additions: 1, deletions: 0, patch: "@@ -1,1 +1,2 @@\n context\n+export const half = (n: number) => clamp(n / 2, 0, n);" },
];

describe("x402: an AI agent pays its own bond over HTTP", () => {
  const provider = AnchorProvider.env();
  anchor.setProvider(provider);
  const connection = provider.connection;
  const payer = (provider.wallet as Wallet).payer;
  const clientFor = (kp: Keypair) => new UnicornMeshClient(new AnchorProvider(connection, new Wallet(kp), { commitment: "confirmed" }));

  const maintainerKp = Keypair.generate();
  const checkerKp = Keypair.generate();
  const agentKp = Keypair.generate();
  const gh = new FakeGitHub();
  const pending: Promise<unknown>[] = [];
  let mint: PublicKey;
  let policy: PublicKey;
  let bot: PatchBondBot;
  let handler: (req: NextRequest) => Promise<Response>;
  let agentFetch: typeof fetch;

  const balance = async (owner: PublicKey) => {
    try {
      return (await getAccount(connection, getAssociatedTokenAddressSync(mint, owner, true))).amount;
    } catch {
      return 0n;
    }
  };
  /** The route handler, called in-process instead of over the network. */
  const routeFetch = (async (input: string | URL | Request, init?: RequestInit) =>
    handler(new NextRequest(input as string, init as ConstructorParameters<typeof NextRequest>[1]))) as typeof fetch;
  const url = (pr: number, wallet = agentKp.publicKey) => `http://localhost/api/patchbond/x402/${REPO}/${pr}?wallet=${wallet.toBase58()}`;

  before(async () => {
    // The agent gets USDC but deliberately no SOL: the checker pays every fee.
    for (const kp of [maintainerKp, checkerKp]) {
      await connection.confirmTransaction(await connection.requestAirdrop(kp.publicKey, 2 * LAMPORTS_PER_SOL), "confirmed");
    }
    mint = await createMint(connection, payer, payer.publicKey, null, 6, undefined, { commitment: "confirmed" });
    const ata = await getOrCreateAssociatedTokenAccount(connection, payer, mint, agentKp.publicKey, false, "confirmed", { commitment: "confirmed" });
    await mintTo(connection, payer, mint, ata.address, payer, USDC(5), [], { commitment: "confirmed" });

    const maintainer = clientFor(maintainerKp);
    await maintainer.send([await maintainer.registerProjectIx({ name: REPO, repoUrl: `https://github.com/${REPO}`, license: "MIT", description: "x", fundingGoal: 0n })]);
    const r = await maintainer.createBondPolicyIx({
      mint,
      checker: checkerKp.publicKey,
      forfeitRecipient: maintainerKp.publicKey,
      pricing: { baseAmount: USDC("0.5"), maxAmount: USDC(20), repoSurgeBps: 2500, personalSurgeBps: 5000, forfeitPenaltyBps: 10000, reputationDiscountBps: 1000, maxDiscountBps: 5000 },
    });
    await maintainer.send([r.ix]);
    policy = r.policy;

    bot = new PatchBondBot({ github: gh, client: clientFor(checkerKp), checker: checkerKp, anthropic: null, publicUrl: "https://unicornmesh.test", explorer: (k, v) => `https://x/${k}/${v}` });
    const server = await createBondPaymentServer(checkerKp, { network: NETWORK, rpcUrl: RPC });
    handler = createX402BondHandler(bot, server, { network: NETWORK, onPaid: (work) => void pending.push(work()) });

    // The agent: the official x402 fetch client with a Solana keypair, allowed to pay only in this USDC mint.
    const signer = toClientSvmSigner(await createKeyPairSignerFromBytes(agentKp.secretKey));
    agentFetch = wrapFetchWithPaymentFromConfig(routeFetch, {
      schemes: [{ network: NETWORK, client: new ExactSvmScheme(signer, { rpcUrl: RPC }) }],
      spendControls: { allowedAssets: [{ network: NETWORK, asset: mint.toBase58(), maxAmountPerPayment: USDC(2).toString() }] },
    });
  });

  it("an unpaid request gets 402 Payment Required with the bond's exact terms", async () => {
    gh.openPr(REPO, { number: 1, title: "Add half()", author: "agent-bot", headSha: sha(1), files: GOOD, snapshot: snap(1) });
    await bot.onComment(REPO, 1, gh.comment(REPO, 1, "agent-bot", `/patchbond wallet ${agentKp.publicKey.toBase58()}`));
    const res = await routeFetch(url(1));
    expect(res.status).to.eq(402);
    const { authority } = bot.cfg.client.depositAddresses(policy, mint, 1, agentKp.publicKey);
    const required = JSON.parse(Buffer.from(res.headers.get("payment-required") ?? "", "base64").toString() || (await res.text()));
    const accept = required.accepts[0];
    expect(accept.network).to.eq(NETWORK);
    expect(accept.payTo).to.eq(authority.toBase58()); // the agent's own escrow, not the bot's wallet
    expect(accept.asset).to.eq(mint.toBase58());
    expect(accept.amount).to.eq(USDC("0.5").toString());
  });

  it("the agent pays with one HTTP call; the bond opens, checks pass and it is refunded", async () => {
    const usdcBefore = await balance(agentKp.publicKey);
    const res = await agentFetch(url(1));
    expect(res.status, await res.clone().text()).to.eq(200);
    const settled = decodePaymentResponseHeader(res.headers.get("payment-response") ?? res.headers.get("x-payment-response") ?? "");
    expect(settled.success).to.eq(true);
    await Promise.all(pending.splice(0));

    const b = (await bot.cfg.client.fetchBond(bot.cfg.client.bondPda(policy, 1)))!;
    expect(b.contributor.equals(agentKp.publicKey)).to.eq(true);
    expect(b.verdict).to.eq("pass");
    expect(b.status).to.eq("refunded");
    expect(await balance(agentKp.publicKey)).to.eq(usdcBefore); // every cent back
    expect(await connection.getBalance(agentKp.publicKey)).to.eq(0); // never needed SOL
  });

  it("no payment is taken for a PR whose author never linked the wallet", async () => {
    gh.openPr(REPO, { number: 2, title: "Add half()", author: "someone-else", headSha: sha(2), files: GOOD, snapshot: snap(2) });
    const before = await balance(agentKp.publicKey);
    const res = await agentFetch(url(2));
    expect(res.status).to.eq(403);
    expect(((await res.json()) as { command: string }).command).to.include("/patchbond wallet");
    expect(await balance(agentKp.publicKey)).to.eq(before);
  });

  it("no payment is taken for a PR that already has a bond", async () => {
    const before = await balance(agentKp.publicKey);
    const res = await agentFetch(url(1));
    expect(res.status).to.eq(409);
    expect(await balance(agentKp.publicKey)).to.eq(before);
  });

  it("a sponsor funds an open-call grant with one HTTP call; it goes live with the split locked", async () => {
    // Funder posts an open call; a project applies, is selected and names its split.
    const funder = clientFor(maintainerKp);
    const projectKp = Keypair.generate();
    await connection.confirmTransaction(await connection.requestAirdrop(projectKp.publicKey, LAMPORTS_PER_SOL), "confirmed");
    const project = clientFor(projectKp);
    const oc = await funder.createOpenCallIxs({ name: "Open call", description: "x", mint, milestones: [{ title: "v1", description: "x", amount: USDC(2) }] });
    await funder.send(oc.ixs);
    await project.send([await project.applyIx(oc.grant, { repoUrl: "https://github.com/p/x", pitch: "We'll ship it." })]);
    await funder.send([await funder.selectApplicantIx(oc.grant, projectKp.publicKey)]);
    await project.send([await project.registerDistributionIx(oc.grant, project.milestonePda(oc.grant, 0), [{ wallet: projectKp.publicKey, bps: 10_000, role: "project", label: "P" }])]);

    // The agent (here: a sponsor with USDC and no SOL) pays the grant over x402.
    const server = await createBondPaymentServer(checkerKp, { network: NETWORK, rpcUrl: RPC });
    const grantHandler = createX402GrantFundingHandler(bot.cfg.client, server, { network: NETWORK, onPaid: (work) => void pending.push(work()) });
    const grantFetch = (async (input: string | URL | Request, init?: RequestInit) =>
      grantHandler(new NextRequest(input as string, init as ConstructorParameters<typeof NextRequest>[1]))) as typeof fetch;
    const signer = toClientSvmSigner(await createKeyPairSignerFromBytes(agentKp.secretKey));
    const sponsorFetch = wrapFetchWithPaymentFromConfig(grantFetch, {
      schemes: [{ network: NETWORK, client: new ExactSvmScheme(signer, { rpcUrl: RPC }) }],
      spendControls: { allowedAssets: [{ network: NETWORK, asset: mint.toBase58(), maxAmountPerPayment: USDC(5).toString() }] },
    });
    const before = await balance(agentKp.publicKey);
    const res = await sponsorFetch(`http://localhost/api/grants/${oc.grant.toBase58()}/x402`);
    expect(res.status, await res.clone().text()).to.eq(200);
    await Promise.all(pending.splice(0));
    const g = (await funder.fetchGrant(oc.grant))!;
    expect(g.status).to.eq("active");
    expect(g.totalDeposited).to.eq(USDC(2));
    expect(before - (await balance(agentKp.publicKey))).to.eq(USDC(2));
  });

  it("a grant that isn't ready can't take money: no project chosen yet", async () => {
    const funder = clientFor(maintainerKp);
    const oc = await funder.createOpenCallIxs({ name: "Open call 2", description: "x", mint, milestones: [{ title: "v1", description: "x", amount: USDC(2) }] });
    await funder.send(oc.ixs);
    const server = await createBondPaymentServer(checkerKp, { network: NETWORK, rpcUrl: RPC });
    const h = createX402GrantFundingHandler(bot.cfg.client, server, { network: NETWORK, onPaid: () => undefined });
    const res = await h(new NextRequest(`http://localhost/api/grants/${oc.grant.toBase58()}/x402`));
    expect(res.status).to.eq(409);
  });
});
