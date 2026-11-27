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
