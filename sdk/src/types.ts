import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import type { Role } from "./math";

export type GrantStatus = "draft" | "active" | "completed" | "cancelled";
export type MilestoneStatus =
  | "pending"
  | "submitted"
  | "changesRequested"
  | "approved"
  | "rejected"
  | "paid";

export const enumKey = <T extends string>(e: Record<string, unknown>): T => Object.keys(e)[0] as T;
export const roleArg = (r: Role) => ({ [r]: {} }) as any;

export interface RecipientInput {
  wallet: PublicKey;
  bps: number;
  role: Role;
  label: string;
  repoUrl?: string;
}

export interface MilestoneInput {
  title: string;
  description: string;
  /** base units */
  amount: bigint;
  recipients: RecipientInput[];
}

export interface GrantView {
  address: PublicKey;
  authority: PublicKey;
  approver: PublicKey;
  project: PublicKey;
  mint: PublicKey;
  vault: PublicKey;
  grantId: BN;
  name: string;
  description: string;
  repoUrl: string;
  metadataUri: string;
  totalDeposited: bigint;
  totalReleased: bigint;
  totalWithdrawn: bigint;
  totalAllocated: bigint;
  totalForfeited: bigint;
  status: GrantStatus;
  milestoneCount: number;
  configuredCount: number;
  paidCount: number;
  rejectedCount: number;
  approvedUnpaid: number;
  configNonce: number;
  /** Seconds the approver has before anyone can auto-approve a submission. */
  reviewWindowSecs: number;
  /** Milestones awaiting review. Cancellation is blocked while > 0. */
  submittedCount: number;
  /** Unix time before which the funder cannot cancel (after a change request). */
  resubmitDeadline: number;
  createdAt: number;
  activatedAt: number;
}

export interface RecipientView {
  wallet: PublicKey;
  bps: number;
  role: Role;
  label: string;
  repoUrl: string;
}

export interface MilestoneView {
  address: PublicKey;
  grant: PublicKey;
  index: number;
  title: string;
  description: string;
  amount: bigint;
  status: MilestoneStatus;
  evidenceUri: string;
  evidenceNote: string;
  evidenceHash: number[];
  reviewNote: string;
  approver: PublicKey;
  submissionCount: number;
  submittedAt: number;
  reviewedAt: number;
  approvedAt: number;
  paidAt: number;
}

export interface DistributionView {
  address: PublicKey;
  grant: PublicKey;
  milestone: PublicKey;
  recipients: RecipientView[];
  version: number;
  registeredBy: PublicKey;
  updatedAt: number;
}

export interface RecordView {
  address: PublicKey;
  grant: PublicKey;
  milestone: PublicKey;
  milestoneIndex: number;
  recipients: PublicKey[];
  amounts: bigint[];
  total: bigint;
  configVersion: number;
  executedBy: PublicKey;
  executedAt: number;
  slot: number;
}

export interface ProjectView {
  address: PublicKey;
  owner: PublicKey;
  name: string;
  repoUrl: string;
  license: string;
  description: string;
  fundingGoal: bigint;
  createdAt: number;
  updatedAt: number;
}
