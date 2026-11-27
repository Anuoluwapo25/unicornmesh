# GrantMesh

**GrantMesh is a Solana-based programmable funding protocol for open-source ecosystems.** Organisations and individuals fund open-source projects through milestone-based grants. When a milestone is approved, the funds are distributed automatically to the project *and* to the dependencies that contributed to the work.

> A funder allocates 1,000 USDC to an open-source project. When its first milestone (400 USDC) is approved, **240 USDC** goes to the project, **100 USDC** to an upstream library and **60 USDC** to another dependency, in a single Solana transaction, using percentages committed before any money moved.

GrantMesh is not a bounty board. It is a programmable funding layer that connects milestone grants with funding for the open-source dependencies behind the work.

---

## What it does

| | |
|---|---|
| **Open-source project profiles** | Maintainers register their repository, licence, description and funding need on-chain. Their wallet becomes the funding address. |
| **Dependency registration** | Each milestone carries an explicit list of upstream libraries, tools or infrastructure and their maintainers' wallets. Nothing is inferred automatically. |
| **Milestone-based grants** | Funders deposit USDC into a program-controlled (PDA) escrow and define milestones with fixed amounts. |
| **Dependency-aware distribution** | On approval, the program splits the milestone amount by basis points (10,000 = 100%) between the project and its dependencies. |
| **Locked commitments** | Recipients and percentages are frozen the moment the grant is funded. The funder commits to the exact configuration version they reviewed. |
| **Transparent history** | Allocations, approvals and payouts are Solana accounts. Every payout has an immutable on-chain record and an Explorer link. |
| **Human approval** | Only the grant's approval authority can approve a milestone. No AI, bot or off-chain service can release funds. |

See [COMPETITIVE_ANALYSIS.md](COMPETITIVE_ANALYSIS.md) for how this relates to Drips, GrantFox, POTLOCK, Octasol and others. Drips already pays dependencies on EVM chains. GrantMesh's contribution is combining funder-approved milestones with per-milestone dependency splits in one Solana USDC escrow.

## Status

| Component | Status |
|---|---|
| Anchor program (13 instructions) | ✅ Built, **28 passing tests** on a local validator |
| End-to-end demo with real SPL token transfers | ✅ Verified on a local validator: 240 / 100 / 60 USDC paid, 600 left in escrow (see below) |
| Web app (Next.js 16) | ✅ Builds; all pages render against live program state |
| **Devnet deployment** | ⏳ **Pending.** The deploy wallet needs about 3 devnet SOL and the public faucet was rate-limiting. See [Deploying to devnet](#deploying-to-devnet). |
| Supabase metadata | ✅ Optional integration and schema. The app works without it. |
| AI grant assistant (optional in brief) | ❌ Not implemented |

### Deployment details

| | |
|---|---|
| Program ID | `AcMjJHQC6GKcKZduwBeCpzMw2xniJkDymshhgrDDEwgx` |
| Cluster | Devnet (pending, see above) · Localnet (verified) |
| Token program | SPL Token (`TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`) |
| USDC mint | Configurable via `NEXT_PUBLIC_USDC_MINT`. Demos use a 6-decimal GrantMesh test-USDC mint created by `yarn test-usdc`. |

## Repository layout

```
programs/grantmesh/     Anchor program (Rust)
  src/state.rs          Grant, Milestone, DistributionConfig, DistributionRecord, ProjectProfile
  src/instructions/     One file per instruction group
tests/grantmesh.ts      28 integration tests (mocha, local validator)
sdk/                    @grantmesh/sdk: TypeScript client, PDAs, split maths
app/                    Next.js web app
scripts/                create-test-usdc.ts, demo.ts
supabase/schema.sql     Optional metadata tables
```

## Quick start (local validator)

Requirements: Rust, Solana CLI ≥ 2.x, Anchor CLI 1.0.x, Node ≥ 20, Yarn 1.

```bash
yarn install                       # installs root, sdk and app workspaces
anchor build && yarn sync-idl      # builds the program and copies the IDL into the SDK
anchor test --validator legacy     # 28 tests on a fresh local validator
```

Run the full stack locally:

```bash
# 1. validator with the program preloaded
solana-test-validator --reset --bpf-program AcMjJHQC6GKcKZduwBeCpzMw2xniJkDymshhgrDDEwgx target/deploy/grantmesh.so

# 2. fund your CLI wallet, create a test-USDC mint and write app/.env.local
solana airdrop 100 $(solana address -k ~/.config/solana/id.json) --url localhost
RPC_URL=http://127.0.0.1:8899 yarn test-usdc

# 3. run the 1,000 USDC demo (real token transfers, balances asserted)
RPC_URL=http://127.0.0.1:8899 yarn demo

# 4. start the app
yarn dev            # http://localhost:3000
```

To use the app locally, point your wallet (Phantom, Solflare or Backpack) at a custom RPC `http://127.0.0.1:8899`, then use the **USDC** button in the top bar to mint test USDC.

### Demo output (local validator, verified)

```
✓ Registered project profile: solana-indexer
✓ Registered project profile: borsh-lite
✓ Registered project profile: rpc-pool
✓ Grant created and funded: DiAPCAAF4P8HkpewrnGTGSKn7HgiDWQbDoTwfmBjX4vH
  Vault balance: 1000 USDC
✓ Milestone 1 submitted by project
✓ Milestone 1 approved and distributed (single transaction)

On-chain balance changes:
  Project       +240 USDC
  Dependency A  +100 USDC
  Dependency B  +60 USDC
  Vault remaining 600 USDC (for milestone 2)

✅ Verified: 240 / 100 / 60 USDC distributed, 600 USDC remains escrowed.
```

## Deploying to devnet

```bash
# 1. fund the deploy wallet (about 3 SOL: about 2.1 SOL rent for the 414 KB program, plus fees)
#    https://faucet.solana.com, or: solana airdrop 2 --url devnet  (repeat; rate-limited)
solana balance -k ~/.config/solana/id.json --url devnet

# 2. deploy (the program ID comes from target/deploy/grantmesh-keypair.json)
anchor deploy --provider.cluster devnet

# 3. create the devnet test-USDC mint + faucet and write app/.env.local
RPC_URL=https://api.devnet.solana.com yarn test-usdc

# 4. run the demo on devnet and keep the printed Explorer links
RPC_URL=https://api.devnet.solana.com yarn demo

# 5. run the app against devnet
yarn dev
```

To use Circle's devnet USDC instead of the test mint, set `NEXT_PUBLIC_USDC_MINT=4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` and get tokens from faucet.circle.com.

## Configuration

`app/.env.local` (see [app/.env.example](app/.env.example)):

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SOLANA_CLUSTER` | `devnet`, `localnet` or `mainnet-beta` |
| `NEXT_PUBLIC_RPC_URL` | RPC endpoint |
| `NEXT_PUBLIC_PROGRAM_ID` | Deployed program ID |
| `NEXT_PUBLIC_USDC_MINT` | 6-decimal mint used for new grants |
| `FAUCET_SECRET_KEY` | *Server only.* Test-USDC mint authority for `/api/faucet`. Never commit it. |
| `NEXT_PUBLIC_SUPABASE_URL` / `_ANON_KEY` | Optional metadata store. Apply `supabase/schema.sql`. |

## The web app

| Page | What it shows |
|---|---|
| **Dashboard** `/` | Totals deposited and distributed, active grants, pending approvals, recent payouts, and the latest payout drawn as a flow diagram |
| **Create grant** `/grants/new` | Four steps: project (from the on-chain registry or a pasted wallet), milestones, dependency split (shared or per milestone, live preview), then a review of every address and amount before signing. One wallet approval creates and funds the grant. |
| **Grant detail** `/grants/[address]` | Funder, project, approver, vault, balances, milestone timeline with evidence and payout receipts, per-milestone dependency flow, funder controls (fund, withdraw, cancel) |
| **Milestone review** `/review` | Queue for the approval authority: acceptance criteria, evidence links, and the exact split that **Approve & distribute** will pay |
| **My funding** `/recipient` | For projects and dependency maintainers: every allocation committed to their wallet, amounts received, and payout transactions |
| **Dependency network** `/network` | Funders → projects → dependencies, weighted by committed and paid USDC |
| **Projects** `/projects` | Open-source project registry. Register or edit your profile. |

All financial data on screen is read from Solana. Nothing is mocked. The only illustration is the dashboard hero before any payout exists, and it is labelled as such.

## SDK

```ts
import { GrantMeshClient, toBaseUnits } from "@grantmesh/sdk";

const gm = new GrantMeshClient(anchorProvider);           // or new GrantMeshClient(connection) for read-only

const { grant } = await gm.createFundedGrant({
  name: "Indexer grant",
  description: "Two releases of an open-source indexer",
  repoUrl: "https://github.com/org/indexer",
  project: projectWallet,
  mint: usdcMint,
  deposit: toBaseUnits(1000),
  milestones: [
    {
      title: "v1",
      description: "Public API",
      amount: toBaseUnits(400),
      recipients: [
        { wallet: projectWallet, bps: 6000, role: "project", label: "indexer" },
        { wallet: libA, bps: 2500, role: "dependency", label: "borsh-lite" },
        { wallet: libB, bps: 1500, role: "dependency", label: "rpc-pool" },
      ],
    },
  ],
});

await gm.send([await gm.submitMilestoneIx(grant, gm.milestonePda(grant, 0), prUrl, note, sha256)]); // as the project
await gm.approveAndRelease(grant, gm.milestonePda(grant, 0));                                       // as the approver
```

Other helpers: `registerProjectIx`, `depositIx`, `reviewIx("approve" | "reject" | "changes")`, `autoApproveIx` / `autoApproveAndRelease`, `release`, `cancelIx`, `withdrawIx`, `fetchGrants`, `fetchMilestones`, `fetchDistributions`, `fetchRecords`, `fetchProjects`, `splitAmount`, and the PDA finders.

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md): accounts, lifecycle, instructions, split maths, design decisions
- [SECURITY.md](SECURITY.md): controls and the tests that cover them, trust model, known risks
- [COMPETITIVE_ANALYSIS.md](COMPETITIVE_ANALYSIS.md): prior art and positioning

## Limitations

- Unaudited hackathon MVP. Do not use on mainnet with real funds.
- A single approver key per grant. Use a multisig address for production.
- Up to 8 recipients per milestone and 16 milestones per grant.
- Recipients can't be changed after funding, even if a key is lost. This is deliberate.
- Evidence is links plus a SHA-256 hash, with no automatic GitHub verification.
- Account discovery uses `getProgramAccounts`. A production deployment would need an indexer.
- The optional AI assistant is not implemented.

## Licence

MIT
