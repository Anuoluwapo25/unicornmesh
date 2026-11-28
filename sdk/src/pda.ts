import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";

const enc = (s: string) => Buffer.from(s, "utf8");
const u16 = (n: number) => {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n);
  return b;
};
const u64 = (n: BN | number | bigint) => new BN(n.toString()).toArrayLike(Buffer, "le", 8);

export const findGrant = (programId: PublicKey, funder: PublicKey, grantId: BN | number | bigint) =>
  PublicKey.findProgramAddressSync([enc("grant"), funder.toBuffer(), u64(grantId)], programId)[0];

export const findVault = (programId: PublicKey, grant: PublicKey) =>
  PublicKey.findProgramAddressSync([enc("vault"), grant.toBuffer()], programId)[0];

export const findMilestone = (programId: PublicKey, grant: PublicKey, index: number) =>
  PublicKey.findProgramAddressSync([enc("milestone"), grant.toBuffer(), u16(index)], programId)[0];

export const findDistribution = (programId: PublicKey, milestone: PublicKey) =>
  PublicKey.findProgramAddressSync([enc("distribution"), milestone.toBuffer()], programId)[0];

export const findRecord = (programId: PublicKey, milestone: PublicKey) =>
  PublicKey.findProgramAddressSync([enc("record"), milestone.toBuffer()], programId)[0];

export const findProject = (programId: PublicKey, owner: PublicKey) =>
  PublicKey.findProgramAddressSync([enc("project"), owner.toBuffer()], programId)[0];

// ───────────── PatchBond ─────────────
export const findBondPolicy = (programId: PublicKey, project: PublicKey) =>
  PublicKey.findProgramAddressSync([enc("bond_policy"), project.toBuffer()], programId)[0];

export const findBondVault = (programId: PublicKey, policy: PublicKey) =>
  PublicKey.findProgramAddressSync([enc("bond_vault"), policy.toBuffer()], programId)[0];

export const findBond = (programId: PublicKey, policy: PublicKey, prNumber: BN | number | bigint) =>
  PublicKey.findProgramAddressSync([enc("bond"), policy.toBuffer(), u64(prNumber)], programId)[0];

export const findContributor = (programId: PublicKey, wallet: PublicKey) =>
  PublicKey.findProgramAddressSync([enc("contributor"), wallet.toBuffer()], programId)[0];

/** Owner of a contributor's pre-paid bond deposit (e.g. an x402 payment) for one PR. */
export const findDepositAuthority = (programId: PublicKey, policy: PublicKey, prNumber: BN | number | bigint, contributor: PublicKey) =>
  PublicKey.findProgramAddressSync([enc("deposit"), policy.toBuffer(), u64(prNumber), contributor.toBuffer()], programId)[0];

// ───────────── Open calls and grant escrow ─────────────
export const findApplication = (programId: PublicKey, grant: PublicKey, applicant: PublicKey) =>
  PublicKey.findProgramAddressSync([enc("application"), grant.toBuffer(), applicant.toBuffer()], programId)[0];

/** Owner of a grant's funding escrow (e.g. x402 payments to the grant). */
export const findGrantEscrow = (programId: PublicKey, grant: PublicKey) =>
  PublicKey.findProgramAddressSync([enc("grant_escrow"), grant.toBuffer()], programId)[0];
