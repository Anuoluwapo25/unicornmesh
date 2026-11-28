import { AnchorProvider, Program, type Idl } from "@anchor-lang/core";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import BN from "bn.js";

import idlJson from "./idl/unicornmesh.json";
import type { Unicornmesh } from "./idl/unicornmesh";
import {
  findBond,
  findBondPolicy,
  findBondVault,
  findContributor,
  findDepositAuthority,
  findApplication,
  findGrantEscrow,
  findDistribution,
  findGrant,
  findMilestone,
  findProject,
  findRecord,
  findVault,
} from "./pda";
import {
  enumKey,
  roleArg,
  type DistributionView,
  type GrantView,
  type MilestoneInput,
  type MilestoneView,
  type ProjectView,
  type RecipientInput,
  type RecordView,
  verdictArg,
  type BondPolicyView,
  type BondView,
  type ContributorView,
  type ApplicationView,
  type Verdict,
} from "./types";
import { quoteBond, type BondPricingInput, type Role } from "./math";

export const IDL = idlJson as unknown as Unicornmesh;
export const DEFAULT_PROGRAM_ID = new PublicKey((idlJson as { address: string }).address);
const MAX_TX_BYTES = 1232;

const bn = (v: bigint | number) => new BN(v.toString());
const big = (v: BN) => BigInt(v.toString());
const num = (v: BN | number) => (typeof v === "number" ? v : v.toNumber());

/** Minimal read-only provider so the client can fetch without a wallet. */
function readonlyProvider(connection: Connection): AnchorProvider {
  const wallet = {
    publicKey: PublicKey.default,
    signTransaction: async () => {
      throw new Error("Connect a wallet to sign");
    },
    signAllTransactions: async () => {
      throw new Error("Connect a wallet to sign");
    },
  };
  return new AnchorProvider(connection, wallet as any, { commitment: "confirmed" });
}

export class UnicornMeshClient {
  readonly program: Program<Unicornmesh>;
  readonly provider: AnchorProvider;

  constructor(providerOrConnection: AnchorProvider | Connection, programId?: PublicKey) {
    this.provider =
      providerOrConnection instanceof Connection
        ? readonlyProvider(providerOrConnection)
        : providerOrConnection;
    const idl = { ...(idlJson as Idl), address: (programId ?? DEFAULT_PROGRAM_ID).toBase58() };
    this.program = new Program(idl as unknown as Unicornmesh, this.provider);
  }

  get programId() {
    return this.program.programId;
  }
  get connection() {
    return this.provider.connection;
  }
  get wallet() {
    return this.provider.wallet.publicKey;
  }

  // ───────────────────────── PDAs ─────────────────────────
  grantPda = (funder: PublicKey, grantId: BN | number | bigint) => findGrant(this.programId, funder, grantId);
  vaultPda = (grant: PublicKey) => findVault(this.programId, grant);
  milestonePda = (grant: PublicKey, index: number) => findMilestone(this.programId, grant, index);
  distributionPda = (milestone: PublicKey) => findDistribution(this.programId, milestone);
  recordPda = (milestone: PublicKey) => findRecord(this.programId, milestone);
  projectPda = (owner: PublicKey) => findProject(this.programId, owner);
  bondPolicyPda = (maintainer: PublicKey) => findBondPolicy(this.programId, this.projectPda(maintainer));
  bondVaultPda = (policy: PublicKey) => findBondVault(this.programId, policy);
  bondPda = (policy: PublicKey, prNumber: number | bigint) => findBond(this.programId, policy, prNumber);
  contributorPda = (wallet: PublicKey) => findContributor(this.programId, wallet);
  applicationPda = (grant: PublicKey, applicant: PublicKey) => findApplication(this.programId, grant, applicant);
  grantEscrowPda = (grant: PublicKey) => findGrantEscrow(this.programId, grant);
  depositAuthorityPda = (policy: PublicKey, prNumber: number | bigint, contributor: PublicKey) =>
    findDepositAuthority(this.programId, policy, prNumber, contributor);

  // ───────────────────── Instruction builders ─────────────────────

  async registerProjectIx(p: {
    name: string;
    repoUrl: string;
    license: string;
    description: string;
    fundingGoal: bigint;
    update?: boolean;
  }) {
    const args = [p.name, p.repoUrl, p.license, p.description, bn(p.fundingGoal)] as const;
    const project = this.projectPda(this.wallet);
    if (p.update) {
      return this.program.methods
        .updateProject(...args)
        .accountsPartial({ owner: this.wallet, project })
        .instruction();
    }
    return this.program.methods
      .registerProject(...args)
      .accountsPartial({ owner: this.wallet, project, systemProgram: SystemProgram.programId })
      .instruction();
  }

  async createGrantIx(p: {
    grantId: bigint;
    name: string;
    description: string;
    repoUrl: string;
    metadataUri?: string;
    project: PublicKey;
    approver?: PublicKey | null;
    mint: PublicKey;
    /** Seconds the approver has before anyone can auto-approve. Default: 7 days. */
    reviewWindowSecs?: number | null;
  }) {
    const grant = this.grantPda(this.wallet, p.grantId);
    const ix = await this.program.methods
      .createGrant({
        grantId: bn(p.grantId),
        name: p.name,
        description: p.description,
        repoUrl: p.repoUrl,
        metadataUri: p.metadataUri ?? "",
        project: p.project,
        approver: p.approver ?? null,
        reviewWindowSecs: p.reviewWindowSecs != null ? bn(p.reviewWindowSecs) : null,
      })
      .accountsPartial({
        authority: this.wallet,
        grant,
        mint: p.mint,
        vault: this.vaultPda(grant),
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    return { ix, grant };
  }

  async createMilestoneIx(grant: PublicKey, index: number, title: string, description: string, amount: bigint) {
    const milestone = this.milestonePda(grant, index);
    const ix = await this.program.methods
      .createMilestone(index, title, description, bn(amount))
      .accountsPartial({ authority: this.wallet, grant, milestone, systemProgram: SystemProgram.programId })
      .instruction();
    return { ix, milestone };
  }

  async registerDistributionIx(grant: PublicKey, milestone: PublicKey, recipients: RecipientInput[]) {
    return this.program.methods
      .registerDistribution(
        recipients.map((r) => ({
          wallet: r.wallet,
          bps: r.bps,
          role: roleArg(r.role),
          label: r.label,
          repoUrl: r.repoUrl ?? "",
        })),
      )
      .accountsPartial({
        signer: this.wallet,
        grant,
        milestone,
        distribution: this.distributionPda(milestone),
        systemProgram: SystemProgram.programId,
      })
      .instruction();
  }

  async depositIx(grant: PublicKey, mint: PublicKey, amount: bigint, expectedNonce: number) {
    return this.program.methods
      .depositFunds(bn(amount), expectedNonce)
      .accountsPartial({
        authority: this.wallet,
        grant,
        mint,
        funderToken: getAssociatedTokenAddressSync(mint, this.wallet),
        vault: this.vaultPda(grant),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
  }

  async submitMilestoneIx(grant: PublicKey, milestone: PublicKey, evidenceUri: string, note: string, hash: Uint8Array) {
    return this.program.methods
      .submitMilestone(evidenceUri, note, Array.from(hash))
      .accountsPartial({ project: this.wallet, grant, milestone })
      .instruction();
  }

  async reviewIx(kind: "approve" | "reject" | "changes", grant: PublicKey, milestone: PublicKey, note = "") {
    const accounts = { approver: this.wallet, grant, milestone };
    const m = this.program.methods;
    const builder =
      kind === "approve" ? m.approveMilestone(note) : kind === "reject" ? m.rejectMilestone(note) : m.requestChanges(note);
    return builder.accountsPartial(accounts).instruction();
  }

  /** Permissionless: approves a submission the approver left unreviewed past the review window. */
  async autoApproveIx(grant: PublicKey, milestone: PublicKey) {
    return this.program.methods
      .autoApproveMilestone()
      .accountsPartial({ caller: this.wallet, grant, milestone })
      .instruction();
  }

  /** Auto-approve and pay out in one transaction. */
  async autoApproveAndRelease(grant: PublicKey, milestone: PublicKey) {
    const approve = await this.autoApproveIx(grant, milestone);
    const { pre, release } = await this.releaseIxs(grant, milestone);
    const cu = ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 });
    return this.send([cu, approve, ...pre, release]);
  }

  /** ATA-creation pre-instructions plus the release instruction itself. */
  async releaseIxs(grant: PublicKey, milestone: PublicKey) {
    const g = await this.program.account.grant.fetch(grant);
    const dist = await this.program.account.distributionConfig.fetch(this.distributionPda(milestone));
    const atas = dist.recipients.map((r) => getAssociatedTokenAddressSync(g.mint, r.wallet, true));
    const pre = dist.recipients.map((r, i) =>
      createAssociatedTokenAccountIdempotentInstruction(this.wallet, atas[i], r.wallet, g.mint),
    );
    const release = await this.program.methods
      .releaseMilestoneFunds()
      .accountsPartial({
        payer: this.wallet,
        grant,
        milestone,
        distribution: this.distributionPda(milestone),
        record: this.recordPda(milestone),
        mint: g.mint,
        vault: g.vault,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .remainingAccounts(atas.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })))
      .instruction();
    return { pre, release };
  }

  async cancelIx(grant: PublicKey) {
    return this.program.methods.cancelGrant().accountsPartial({ authority: this.wallet, grant }).instruction();
  }

  async withdrawIx(grant: PublicKey, mint: PublicKey) {
    return this.program.methods
      .withdrawRemainingFunds()
      .accountsPartial({
        authority: this.wallet,
        grant,
        mint,
        funderToken: getAssociatedTokenAddressSync(mint, this.wallet),
        vault: this.vaultPda(grant),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
  }

  // ───────────────────── Open calls ─────────────────────

  /** Funder (this wallet): an open-call grant with its milestones and no project yet. */
  async createOpenCallIxs(p: { grantId?: bigint; name: string; description: string; mint: PublicKey; milestones: { title: string; description: string; amount: bigint }[]; reviewWindowSecs?: number | null }) {
    const grantId = p.grantId ?? BigInt(Date.now());
    const { ix, grant } = await this.createGrantIx({ grantId, name: p.name, description: p.description, repoUrl: "", project: PublicKey.default, mint: p.mint, reviewWindowSecs: p.reviewWindowSecs });
    const ixs: TransactionInstruction[] = [ix];
    for (const [i, m] of p.milestones.entries()) ixs.push((await this.createMilestoneIx(grant, i, m.title, m.description, m.amount)).ix);
    return { ixs, grant, grantId };
  }

  /** Applicant (this wallet) applies to an open-call grant. */
  async applyIx(grant: PublicKey, p: { repoUrl: string; pitch: string; proposalUri?: string }) {
    return this.program.methods
      .applyToGrant(p.repoUrl, p.pitch, p.proposalUri ?? "")
      .accountsPartial({ applicant: this.wallet, grant, application: this.applicationPda(grant, this.wallet), systemProgram: SystemProgram.programId })
      .instruction();
  }

  /** Funder (this wallet) selects an applicant; it becomes the grant's project. */
  async selectApplicantIx(grant: PublicKey, applicant: PublicKey) {
    return this.program.methods
      .selectApplicant()
      .accountsPartial({ authority: this.wallet, grant, application: this.applicationPda(grant, applicant) })
      .instruction();
  }

  // ───────────────────── Grant escrow (x402 funding) ─────────────────────

  /** A grant's escrow: money paid here can only fund this grant or return to its funder. */
  grantEscrowAddresses(grant: PublicKey, mint: PublicKey) {
    const authority = this.grantEscrowPda(grant);
    return { authority, token: getAssociatedTokenAddressSync(mint, authority, true) };
  }

  createGrantEscrowAccountIx(grant: PublicKey, mint: PublicKey) {
    const { authority, token } = this.grantEscrowAddresses(grant, mint);
    return createAssociatedTokenAccountIdempotentInstruction(this.wallet, token, authority, mint);
  }

  /** Anyone: moves the escrow into the grant as a deposit (same rules as depositing directly). */
  async fundFromEscrowIx(grant: PublicKey, expectedNonce: number) {
    const g = await this.program.account.grant.fetch(grant);
    const { authority, token } = this.grantEscrowAddresses(grant, g.mint);
    return this.program.methods
      .fundFromEscrow(expectedNonce)
      .accountsPartial({ caller: this.wallet, grant, mint: g.mint, vault: g.vault, escrowAuthority: authority, escrow: token, tokenProgram: TOKEN_PROGRAM_ID })
      .instruction();
  }

  /** Anyone: returns unused escrow to the grant's funder. */
  async reclaimGrantEscrowIxs(grant: PublicKey) {
    const g = await this.program.account.grant.fetch(grant);
    const { authority, token } = this.grantEscrowAddresses(grant, g.mint);
    const funderToken = getAssociatedTokenAddressSync(g.mint, g.authority, true);
    return [
      createAssociatedTokenAccountIdempotentInstruction(this.wallet, funderToken, g.authority, g.mint),
      await this.program.methods
        .reclaimGrantEscrow()
        .accountsPartial({ caller: this.wallet, grant, mint: g.mint, escrowAuthority: authority, escrow: token, funderToken, tokenProgram: TOKEN_PROGRAM_ID })
        .instruction(),
    ];
  }

  // ───────────────────── PatchBond builders ─────────────────────

  private policyArgs(p: BondPolicyInput) {
    const pr = p.pricing;
    return {
      checker: p.checker,
      forfeitRecipient: p.forfeitRecipient,
      pricing: {
        baseAmount: bn(pr.baseAmount),
        maxAmount: bn(pr.maxAmount),
        repoSurgeBps: pr.repoSurgeBps,
        personalSurgeBps: pr.personalSurgeBps,
        forfeitPenaltyBps: pr.forfeitPenaltyBps,
        reputationDiscountBps: pr.reputationDiscountBps,
        maxDiscountBps: pr.maxDiscountBps,
      },
      decisionWindowSecs: p.decisionWindowSecs != null ? bn(p.decisionWindowSecs) : null,
      active: p.active ?? true,
    };
  }

  /** Maintainer (this wallet, which must own a ProjectProfile) creates the repo's bond policy. */
  async createBondPolicyIx(p: BondPolicyInput & { mint: PublicKey }) {
    const project = this.projectPda(this.wallet);
    const policy = findBondPolicy(this.programId, project);
    const ix = await this.program.methods
      .createBondPolicy(this.policyArgs(p))
      .accountsPartial({
        maintainer: this.wallet,
        project,
        policy,
        mint: p.mint,
        vault: this.bondVaultPda(policy),
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    return { ix, policy };
  }

  async updateBondPolicyIx(policy: PublicKey, p: BondPolicyInput) {
    return this.program.methods
      .updateBondPolicy(this.policyArgs(p))
      .accountsPartial({ maintainer: this.wallet, policy })
      .instruction();
  }

  /** Current required bond for `contributor` on `policy`, computed exactly as on-chain. */
  async quoteBond(policy: PublicKey, contributor: PublicKey): Promise<bigint> {
    const p = await this.fetchBondPolicy(policy);
    if (!p) throw new Error("Bond policy not found");
    const c = await this.fetchContributor(contributor);
    return quoteBond(p.pricing, p.openBonds, c ?? undefined);
  }

  /**
   * Opens a bond. Needs signatures from `contributor` (pays the bond) and the
   * policy's checker (vouches the wallet authored the PR). This wallet pays rent.
   */
  async openBondIx(p: {
    policy: PublicKey;
    contributor: PublicKey;
    checker: PublicKey;
    prNumber: number | bigint;
    prUrl: string;
    /** 40-char hex commit SHA. */
    headSha: string;
    maxPrice: bigint;
    /** Skip the client-side duplicate check (tests use this to hit the on-chain guard). */
    skipExistingCheck?: boolean;
  }) {
    const pol = await this.program.account.bondPolicy.fetch(p.policy);
    if (!/^[0-9a-f]{40}$/i.test(p.headSha)) throw new Error("headSha must be a 40-char hex commit SHA");
    const bond = this.bondPda(p.policy, p.prNumber);
    // The program also rejects this (the bond PDA can only be created once),
    // but with an opaque system-program error.
    if (!p.skipExistingCheck && (await this.connection.getAccountInfo(bond, "confirmed"))) {
      throw new Error(`PR #${p.prNumber} already has a bond`);
    }
    const ix = await this.program.methods
      .openBond({
        prNumber: bn(p.prNumber),
        prUrl: p.prUrl,
        headSha: Array.from(Buffer.from(p.headSha, "hex")),
        maxPrice: bn(p.maxPrice),
      })
      .accountsPartial({
        payer: this.wallet,
        contributor: p.contributor,
        checker: p.checker,
        policy: p.policy,
        mint: pol.mint,
        vault: pol.vault,
        contributorToken: getAssociatedTokenAddressSync(pol.mint, p.contributor, true),
        contributorRecord: this.contributorPda(p.contributor),
        bond,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    return { ix, bond };
  }

  /**
   * The address a contributor pays to pre-fund a bond (e.g. via x402): the
   * deposit authority PDA and its USDC token account. Money there can only
   * become that contributor's bond for that PR, or go back to them.
   */
  depositAddresses(policy: PublicKey, mint: PublicKey, prNumber: number | bigint, contributor: PublicKey) {
    const authority = this.depositAuthorityPda(policy, prNumber, contributor);
    return { authority, token: getAssociatedTokenAddressSync(mint, authority, true) };
  }

  /** Idempotently creates the deposit token account (payers must pay into an existing account). */
  createDepositAccountIx(policy: PublicKey, mint: PublicKey, prNumber: number | bigint, contributor: PublicKey) {
    const { authority, token } = this.depositAddresses(policy, mint, prNumber, contributor);
    return createAssociatedTokenAccountIdempotentInstruction(this.wallet, token, authority, mint);
  }

  /** Checker (this wallet) turns a contributor's deposit into their bond; surplus goes back to them. */
  async openBondFromDepositIx(p: { policy: PublicKey; contributor: PublicKey; prNumber: number | bigint; prUrl: string; headSha: string; maxPrice: bigint }) {
    const pol = await this.program.account.bondPolicy.fetch(p.policy);
    if (!/^[0-9a-f]{40}$/i.test(p.headSha)) throw new Error("headSha must be a 40-char hex commit SHA");
    const { authority, token } = this.depositAddresses(p.policy, pol.mint, p.prNumber, p.contributor);
    const contributorToken = getAssociatedTokenAddressSync(pol.mint, p.contributor, true);
    const bond = this.bondPda(p.policy, p.prNumber);
    const pre = createAssociatedTokenAccountIdempotentInstruction(this.wallet, contributorToken, p.contributor, pol.mint);
    const ix = await this.program.methods
      .openBondFromDeposit({ prNumber: bn(p.prNumber), prUrl: p.prUrl, headSha: Array.from(Buffer.from(p.headSha, "hex")), maxPrice: bn(p.maxPrice) })
      .accountsPartial({
        checker: this.wallet,
        contributor: p.contributor,
        policy: p.policy,
        mint: pol.mint,
        vault: pol.vault,
        depositAuthority: authority,
        deposit: token,
        contributorToken,
        contributorRecord: this.contributorPda(p.contributor),
        bond,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    return { ixs: [pre, ix], bond };
  }

  /** Anyone: returns a deposit to the contributor who made it. */
  async reclaimDepositIxs(policy: PublicKey, prNumber: number | bigint, contributor: PublicKey) {
    const pol = await this.program.account.bondPolicy.fetch(policy);
    const { authority, token } = this.depositAddresses(policy, pol.mint, prNumber, contributor);
    const contributorToken = getAssociatedTokenAddressSync(pol.mint, contributor, true);
    return [
      createAssociatedTokenAccountIdempotentInstruction(this.wallet, contributorToken, contributor, pol.mint),
      await this.program.methods
        .reclaimDeposit(bn(prNumber))
        .accountsPartial({ caller: this.wallet, contributor, policy, mint: pol.mint, depositAuthority: authority, deposit: token, contributorToken, tokenProgram: TOKEN_PROGRAM_ID })
        .instruction(),
    ];
  }

  /** Checker (this wallet) posts its signed verdict. Moves no money. */
  async recordVerdictIx(bond: PublicKey, verdict: Exclude<Verdict, "none">, reportHash: Uint8Array, reportUri: string) {
    const b = await this.program.account.bond.fetch(bond);
    return this.program.methods
      .recordVerdict(verdictArg(verdict), Array.from(reportHash), reportUri)
      .accountsPartial({ checker: this.wallet, policy: b.policy, bond })
      .instruction();
  }

  /** Contributor (this wallet) disputes a Slop or Unsure verdict, once. */
  async disputeVerdictIx(bond: PublicKey) {
    const b = await this.program.account.bond.fetch(bond);
    return this.program.methods
      .disputeVerdict()
      .accountsPartial({ contributor: this.wallet, bond, policy: b.policy })
      .instruction();
  }

  private async settleIxs(kind: "refund" | "forfeit", bond: PublicKey, note: string) {
    const b = await this.program.account.bond.fetch(bond);
    const pol = await this.program.account.bondPolicy.fetch(b.policy);
    const owner = kind === "refund" ? b.contributor : b.forfeitRecipient;
    const destination = getAssociatedTokenAddressSync(pol.mint, owner, true);
    const pre = createAssociatedTokenAccountIdempotentInstruction(this.wallet, destination, owner, pol.mint);
    const accounts = {
      caller: this.wallet,
      policy: b.policy,
      bond,
      contributorRecord: this.contributorPda(b.contributor),
      mint: pol.mint,
      vault: pol.vault,
      destination,
      tokenProgram: TOKEN_PROGRAM_ID,
    };
    const m = this.program.methods;
    const ix = await (kind === "refund" ? m.refundBond(note) : m.forfeitBond(note)).accountsPartial(accounts).instruction();
    return [pre, ix];
  }

  /** Maintainer: any time. Anyone: after a Pass verdict or after the deadline. */
  refundBondIxs = (bond: PublicKey, note = "") => this.settleIxs("refund", bond, note);
  /** Maintainer only, on a Slop/Unsure verdict, before the deadline, with a reason. */
  forfeitBondIxs = (bond: PublicKey, reason: string) => this.settleIxs("forfeit", bond, reason);

  // ───────────────────── Sending ─────────────────────

  /** Greedily packs instructions into as few transactions as fit under the size limit. */
  async pack(ixs: TransactionInstruction[]): Promise<Transaction[]> {
    const { blockhash } = await this.connection.getLatestBlockhash("confirmed");
    const fresh = () => {
      const t = new Transaction();
      t.feePayer = this.wallet;
      t.recentBlockhash = blockhash;
      return t;
    };
    const size = (t: Transaction) => {
      try {
        const sigs = new Set(t.instructions.flatMap((i) => i.keys.filter((k) => k.isSigner).map((k) => k.pubkey.toBase58())));
        sigs.add(this.wallet.toBase58());
        return t.serializeMessage().length + 1 + 64 * sigs.size;
      } catch {
        return Infinity;
      }
    };
    const out: Transaction[] = [];
    let cur = fresh();
    for (const ix of ixs) {
      cur.add(ix);
      if (size(cur) > MAX_TX_BYTES) {
        cur.instructions.pop();
        if (cur.instructions.length === 0) throw new Error("Single instruction exceeds transaction size limit");
        out.push(cur);
        cur = fresh().add(ix);
      }
    }
    if (cur.instructions.length) out.push(cur);
    return out;
  }

  /** Signs all transactions with one wallet prompt, then sends them in order. */
  async send(ixs: TransactionInstruction[]): Promise<string[]> {
    const txs = await this.pack(ixs);
    return this.provider.sendAll(txs.map((tx) => ({ tx })), { commitment: "confirmed" });
  }

  /** Sends one transaction that needs extra signers besides this wallet (e.g. open_bond). */
  async sendWith(ixs: TransactionInstruction[], signers: Keypair[]): Promise<string> {
    const tx = new Transaction().add(...ixs);
    return this.provider.sendAndConfirm(tx, signers, { commitment: "confirmed" });
  }

  // ───────────────────── High-level flows ─────────────────────

  /**
   * Full grant setup: create → milestones → distributions → deposit.
   * The deposit commits to the config nonce produced by exactly these steps.
   */
  async createFundedGrant(p: {
    grantId?: bigint;
    name: string;
    description: string;
    repoUrl: string;
    metadataUri?: string;
    project: PublicKey;
    approver?: PublicKey | null;
    mint: PublicKey;
    reviewWindowSecs?: number | null;
    milestones: MilestoneInput[];
    deposit: bigint;
    fund?: boolean;
  }) {
    const grantId = p.grantId ?? BigInt(Date.now());
    const { ix, grant } = await this.createGrantIx({ ...p, grantId });
    const ixs: TransactionInstruction[] = [ix];
    for (const [i, m] of p.milestones.entries()) {
      const { ix: mix, milestone } = await this.createMilestoneIx(grant, i, m.title, m.description, m.amount);
      ixs.push(mix, await this.registerDistributionIx(grant, milestone, m.recipients));
    }
    // Each create_milestone and register_distribution bumps the nonce by one.
    const nonce = p.milestones.length * 2;
    if (p.fund !== false) ixs.push(await this.depositIx(grant, p.mint, p.deposit, nonce));
    const signatures = await this.send(ixs);
    return { grant, grantId, signatures };
  }

  async approveAndRelease(grant: PublicKey, milestone: PublicKey, note = "") {
    const approve = await this.reviewIx("approve", grant, milestone, note);
    const { pre, release } = await this.releaseIxs(grant, milestone);
    const cu = ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 });
    return this.send([cu, approve, ...pre, release]);
  }

  async release(grant: PublicKey, milestone: PublicKey) {
    const { pre, release } = await this.releaseIxs(grant, milestone);
    const cu = ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 });
    return this.send([cu, ...pre, release]);
  }

  // ───────────────────── Fetching ─────────────────────

  private grantFilter(grant: PublicKey) {
    return [{ memcmp: { offset: 8, bytes: grant.toBase58() } }];
  }

  async fetchGrants(): Promise<GrantView[]> {
    const all = await this.program.account.grant.all();
    return all.map((a) => toGrant(a.publicKey, a.account)).sort((a, b) => b.createdAt - a.createdAt);
  }

  async fetchGrant(address: PublicKey): Promise<GrantView | null> {
    const a = await this.program.account.grant.fetchNullable(address);
    return a ? toGrant(address, a) : null;
  }

  async fetchMilestones(grant?: PublicKey): Promise<MilestoneView[]> {
    const all = await this.program.account.milestone.all(grant ? this.grantFilter(grant) : []);
    return all.map((a) => toMilestone(a.publicKey, a.account)).sort((a, b) => a.index - b.index);
  }

  async fetchDistributions(grant?: PublicKey): Promise<DistributionView[]> {
    const all = await this.program.account.distributionConfig.all(grant ? this.grantFilter(grant) : []);
    return all.map((a) => toDistribution(a.publicKey, a.account));
  }

  async fetchRecords(grant?: PublicKey): Promise<RecordView[]> {
    const all = await this.program.account.distributionRecord.all(grant ? this.grantFilter(grant) : []);
    return all.map((a) => toRecord(a.publicKey, a.account)).sort((a, b) => b.executedAt - a.executedAt);
  }

  async fetchProjects(): Promise<ProjectView[]> {
    const all = await this.program.account.projectProfile.all();
    return all.map((a) => toProject(a.publicKey, a.account)).sort((a, b) => b.createdAt - a.createdAt);
  }

  async fetchProject(owner: PublicKey): Promise<ProjectView | null> {
    const address = this.projectPda(owner);
    const a = await this.program.account.projectProfile.fetchNullable(address);
    return a ? toProject(address, a) : null;
  }

  /** Applications to one grant (oldest first), or every application. */
  async fetchApplications(grant?: PublicKey): Promise<ApplicationView[]> {
    const all = await this.program.account.application.all(grant ? this.grantFilter(grant) : []);
    return all
      .map((a) => ({
        address: a.publicKey,
        grant: a.account.grant,
        applicant: a.account.applicant,
        repoUrl: a.account.repoUrl,
        pitch: a.account.pitch,
        proposalUri: a.account.proposalUri,
        status: enumKey(a.account.status) as ApplicationView["status"],
        createdAt: num(a.account.createdAt),
      }))
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  // ───────────────────── PatchBond fetching ─────────────────────

  async fetchBondPolicy(address: PublicKey): Promise<BondPolicyView | null> {
    const a = await this.program.account.bondPolicy.fetchNullable(address);
    return a ? toBondPolicy(address, a) : null;
  }

  async fetchBondPolicies(): Promise<BondPolicyView[]> {
    const all = await this.program.account.bondPolicy.all();
    return all.map((a) => toBondPolicy(a.publicKey, a.account)).sort((a, b) => b.createdAt - a.createdAt);
  }

  async fetchBond(address: PublicKey): Promise<BondView | null> {
    const a = await this.program.account.bond.fetchNullable(address);
    return a ? toBond(address, a) : null;
  }

  /** Bonds for one policy (newest first), or every bond. */
  async fetchBonds(policy?: PublicKey): Promise<BondView[]> {
    const all = await this.program.account.bond.all(policy ? this.grantFilter(policy) : []);
    return all.map((a) => toBond(a.publicKey, a.account)).sort((a, b) => b.openedAt - a.openedAt);
  }

  async fetchContributor(wallet: PublicKey): Promise<ContributorView | null> {
    const address = this.contributorPda(wallet);
    const a = await this.program.account.contributorRecord.fetchNullable(address);
    return a ? toContributor(address, a) : null;
  }
}

// ───────────────────── Normalisers ─────────────────────

function toGrant(address: PublicKey, a: any): GrantView {
  return {
    address,
    authority: a.authority,
    approver: a.approver,
    project: a.project,
    mint: a.mint,
    vault: a.vault,
    grantId: a.grantId,
    name: a.name,
    description: a.description,
    repoUrl: a.repoUrl,
    metadataUri: a.metadataUri,
    totalDeposited: big(a.totalDeposited),
    totalReleased: big(a.totalReleased),
    totalWithdrawn: big(a.totalWithdrawn),
    totalAllocated: big(a.totalAllocated),
    totalForfeited: big(a.totalForfeited),
    status: enumKey(a.status),
    milestoneCount: a.milestoneCount,
    configuredCount: a.configuredCount,
    paidCount: a.paidCount,
    rejectedCount: a.rejectedCount,
    approvedUnpaid: a.approvedUnpaid,
    configNonce: a.configNonce,
    reviewWindowSecs: num(a.reviewWindowSecs),
    submittedCount: a.submittedCount,
    resubmitDeadline: num(a.resubmitDeadline),
    createdAt: num(a.createdAt),
    activatedAt: num(a.activatedAt),
  };
}

function toMilestone(address: PublicKey, a: any): MilestoneView {
  return {
    address,
    grant: a.grant,
    index: a.index,
    title: a.title,
    description: a.description,
    amount: big(a.amount),
    status: enumKey(a.status),
    evidenceUri: a.evidenceUri,
    evidenceNote: a.evidenceNote,
    evidenceHash: a.evidenceHash,
    reviewNote: a.reviewNote,
    approver: a.approver,
    submissionCount: a.submissionCount,
    submittedAt: num(a.submittedAt),
    reviewedAt: num(a.reviewedAt),
    approvedAt: num(a.approvedAt),
    paidAt: num(a.paidAt),
  };
}

function toDistribution(address: PublicKey, a: any): DistributionView {
  return {
    address,
    grant: a.grant,
    milestone: a.milestone,
    recipients: a.recipients.map((r: any) => ({
      wallet: r.wallet,
      bps: r.bps,
      role: enumKey<Role>(r.role),
      label: r.label,
      repoUrl: r.repoUrl,
    })),
    version: a.version,
    registeredBy: a.registeredBy,
    updatedAt: num(a.updatedAt),
  };
}

function toRecord(address: PublicKey, a: any): RecordView {
  return {
    address,
    grant: a.grant,
    milestone: a.milestone,
    milestoneIndex: a.milestoneIndex,
    recipients: a.recipients,
    amounts: a.amounts.map(big),
    total: big(a.total),
    configVersion: a.configVersion,
    executedBy: a.executedBy,
    executedAt: num(a.executedAt),
    slot: num(a.slot),
  };
}

function toProject(address: PublicKey, a: any): ProjectView {
  return {
    address,
    owner: a.owner,
    name: a.name,
    repoUrl: a.repoUrl,
    license: a.license,
    description: a.description,
    fundingGoal: big(a.fundingGoal),
    createdAt: num(a.createdAt),
    updatedAt: num(a.updatedAt),
  };
}

export interface BondPolicyInput {
  checker: PublicKey;
  forfeitRecipient: PublicKey;
  pricing: BondPricingInput;
  /** Default: 7 days. */
  decisionWindowSecs?: number | null;
  active?: boolean;
}

function toBondPolicy(address: PublicKey, a: any): BondPolicyView {
  return {
    address,
    project: a.project,
    maintainer: a.maintainer,
    checker: a.checker,
    mint: a.mint,
    vault: a.vault,
    forfeitRecipient: a.forfeitRecipient,
    pricing: {
      baseAmount: big(a.pricing.baseAmount),
      maxAmount: big(a.pricing.maxAmount),
      repoSurgeBps: a.pricing.repoSurgeBps,
      personalSurgeBps: a.pricing.personalSurgeBps,
      forfeitPenaltyBps: a.pricing.forfeitPenaltyBps,
      reputationDiscountBps: a.pricing.reputationDiscountBps,
      maxDiscountBps: a.pricing.maxDiscountBps,
    },
    decisionWindowSecs: num(a.decisionWindowSecs),
    active: a.active,
    openBonds: a.openBonds,
    openAmount: big(a.openAmount),
    bondCount: num(a.bondCount),
    refundedCount: num(a.refundedCount),
    forfeitedCount: num(a.forfeitedCount),
    totalBonded: big(a.totalBonded),
    totalRefunded: big(a.totalRefunded),
    totalForfeited: big(a.totalForfeited),
    createdAt: num(a.createdAt),
    updatedAt: num(a.updatedAt),
  };
}

function toBond(address: PublicKey, a: any): BondView {
  return {
    address,
    policy: a.policy,
    contributor: a.contributor,
    prNumber: num(a.prNumber),
    prUrl: a.prUrl,
    headSha: Buffer.from(a.headSha).toString("hex"),
    amount: big(a.amount),
    forfeitRecipient: a.forfeitRecipient,
    status: enumKey(a.status),
    verdict: enumKey(a.verdict),
    verdictHash: a.verdictHash,
    verdictUri: a.verdictUri,
    verdictCount: a.verdictCount,
    verdictAt: num(a.verdictAt),
    disputed: a.disputed,
    disputedAt: num(a.disputedAt),
    verdictCountAtDispute: a.verdictCountAtDispute,
    decisionNote: a.decisionNote,
    openedAt: num(a.openedAt),
    decisionDeadline: num(a.decisionDeadline),
    closedAt: num(a.closedAt),
    closedBy: a.closedBy,
  };
}

function toContributor(address: PublicKey, a: any): ContributorView {
  return {
    address,
    wallet: a.wallet,
    openBonds: a.openBonds,
    bondsOpened: a.bondsOpened,
    refunded: a.refunded,
    forfeited: a.forfeited,
    totalBonded: big(a.totalBonded),
    totalRefunded: big(a.totalRefunded),
    totalForfeited: big(a.totalForfeited),
    firstBondAt: num(a.firstBondAt),
    lastBondAt: num(a.lastBondAt),
  };
}

export { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID };
