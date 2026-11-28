"use client";

import { useAnchorWallet, useConnection } from "@solana/wallet-adapter-react";
import { AnchorProvider } from "@anchor-lang/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useSyncExternalStore } from "react";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import {
  UnicornMeshClient,
  type DistributionView,
  type GrantView,
  type MilestoneView,
  type ProjectView,
  type RecordView,
} from "@unicornmesh/sdk";
import { PROGRAM_ID, USDC_MINT } from "./config";

export function useClient() {
  const { connection } = useConnection();
  const wallet = useAnchorWallet();
  return useMemo(() => {
    if (!wallet) return new UnicornMeshClient(connection, PROGRAM_ID);
    const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
    return new UnicornMeshClient(provider, PROGRAM_ID);
  }, [connection, wallet]);
}

export interface Protocol {
  grants: GrantView[];
  milestones: MilestoneView[];
  distributions: DistributionView[];
  records: RecordView[];
  projects: ProjectView[];
}

const noopSubscribe = () => () => {};
/** False during server render and hydration, true afterwards. */
export function useHydrated() {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

/** One snapshot of all UnicornMesh accounts. Solana is the source of truth. */
export function useProtocol() {
  const hydrated = useHydrated();
  const q = useProtocolQuery();
  // Render the same loading state the server rendered until hydration finishes,
  // even if the shared query already resolved elsewhere on the page.
  if (!hydrated) return { ...q, data: undefined, isLoading: true } as typeof q;
  return q;
}

function useProtocolQuery() {
  const client = useClient();
  return useQuery<Protocol>({
    queryKey: ["protocol", PROGRAM_ID.toBase58()],
    queryFn: async () => {
      const [grants, milestones, distributions, records, projects] = await Promise.all([
        client.fetchGrants(),
        client.fetchMilestones(),
        client.fetchDistributions(),
        client.fetchRecords(),
        client.fetchProjects(),
      ]);
      return { grants, milestones, distributions, records, projects };
    },
    staleTime: 10_000,
    refetchInterval: 30_000,
  });
}

export function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}

export interface GrantBundle {
  grant: GrantView;
  milestones: (MilestoneView & { distribution?: DistributionView; record?: RecordView })[];
  records: RecordView[];
}

export function bundleGrant(p: Protocol, address: string): GrantBundle | null {
  const grant = p.grants.find((g) => g.address.toBase58() === address);
  if (!grant) return null;
  const milestones = p.milestones
    .filter((m) => m.grant.equals(grant.address))
    .map((m) => ({
      ...m,
      distribution: p.distributions.find((d) => d.milestone.equals(m.address)),
      record: p.records.find((r) => r.milestone.equals(m.address)),
    }));
  return { grant, milestones, records: p.records.filter((r) => r.grant.equals(grant.address)) };
}

export const projectByWallet = (p: Protocol | undefined, wallet: PublicKey) =>
  p?.projects.find((x) => x.owner.equals(wallet));

/** First (oldest) signature that touched an account: for a record PDA, that is the payout transaction. */
export function useCreationSignature(address?: PublicKey) {
  const { connection } = useConnection();
  return useQuery({
    queryKey: ["sig", address?.toBase58()],
    enabled: !!address,
    staleTime: Infinity,
    queryFn: async () => {
      const sigs = await connection.getSignaturesForAddress(address!, { limit: 20 });
      return sigs.length ? sigs[sigs.length - 1].signature : null;
    },
  });
}

export function useUsdcBalance(owner?: PublicKey | null, mint: PublicKey | null = USDC_MINT) {
  const { connection } = useConnection();
  return useQuery({
    queryKey: ["usdc", owner?.toBase58(), mint?.toBase58()],
    enabled: !!owner && !!mint,
    queryFn: async () => {
      const ata = getAssociatedTokenAddressSync(mint!, owner!, true);
      try {
        const b = await connection.getTokenAccountBalance(ata);
        return BigInt(b.value.amount);
      } catch {
        return 0n;
      }
    },
    refetchInterval: 20_000,
  });
}

export function useSolBalance(owner?: PublicKey | null) {
  const { connection } = useConnection();
  return useQuery({
    queryKey: ["sol", owner?.toBase58()],
    enabled: !!owner,
    queryFn: () => connection.getBalance(owner!),
    refetchInterval: 30_000,
  });
}

/** Every PatchBond policy and bond on-chain, with each policy's repository (from its project profile). */
export interface BondData {
  policies: (import("@unicornmesh/sdk").BondPolicyView & { repo: string })[];
  bonds: (import("@unicornmesh/sdk").BondView & { repo: string })[];
}

export function usePatchBond() {
  const hydrated = useHydrated();
  const client = useClient();
  const q = useQuery<BondData>({
    queryKey: ["patchbond", PROGRAM_ID.toBase58()],
    queryFn: async () => {
      const [policies, bonds, projects] = await Promise.all([client.fetchBondPolicies(), client.fetchBonds(), client.fetchProjects()]);
      const repoOf = (project: PublicKey) => {
        const url = projects.find((p) => p.address.equals(project))?.repoUrl ?? "";
        return url.replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/\.git$|\/+$/g, "") || "unknown/repo";
      };
      const withRepo = policies.map((p) => ({ ...p, repo: repoOf(p.project) }));
      return {
        policies: withRepo,
        bonds: bonds.map((b) => ({ ...b, repo: withRepo.find((p) => p.address.equals(b.policy))?.repo ?? "unknown/repo" })),
      };
    },
    staleTime: 10_000,
    refetchInterval: 30_000,
  });
  if (!hydrated) return { ...q, data: undefined, isLoading: true } as typeof q;
  return q;
}
