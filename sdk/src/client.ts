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
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import BN from "bn.js";

import idlJson from "./idl/grantmesh.json";
import type { Grantmesh } from "./idl/grantmesh";
import {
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
} from "./types";
import type { Role } from "./math";

export const IDL = idlJson as unknown as Grantmesh;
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

export class GrantMeshClient {
  readonly program: Program<Grantmesh>;
  readonly provider: AnchorProvider;

  constructor(providerOrConnection: AnchorProvider | Connection, programId?: PublicKey) {
    this.provider =
      providerOrConnection instanceof Connection
        ? readonlyProvider(providerOrConnection)
        : providerOrConnection;
    const idl = { ...(idlJson as Idl), address: (programId ?? DEFAULT_PROGRAM_ID).toBase58() };
    this.program = new Program(idl as unknown as Grantmesh, this.provider);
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

export { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID };
