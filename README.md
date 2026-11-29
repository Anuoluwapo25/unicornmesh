# UnicornMesh

**UnicornMesh is a Solana-based programmable funding protocol for open-source ecosystems.** Organisations and individuals fund open-source projects through milestone-based grants. When a milestone is approved, the funds are distributed automatically to the project *and* to the dependencies that contributed to the work.

> A funder allocates 1,000 USDC to an open-source project. When its first milestone (400 USDC) is approved, **240 USDC** goes to the project, **100 USDC** to an upstream library and **60 USDC** to another dependency, in a single Solana transaction, using percentages committed before any money moved.

UnicornMesh is not a bounty board. It is a programmable funding layer that connects milestone grants with funding for the open-source dependencies behind the work.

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

See [COMPETITIVE_ANALYSIS.md](COMPETITIVE_ANALYSIS.md) for how this relates to Drips, GrantFox, POTLOCK, Octasol and others. Drips already pays dependencies on EVM chains. UnicornMesh's contribution is combining funder-approved milestones with per-milestone dependency splits in one Solana USDC escrow.

## Status

| Component | Status |
|---|---|
| Anchor program (20 instructions) | ✅ Built. **132 passing tests** (grants, open calls, bonds, x402, bot end-to-end, checker) + 7 Rust unit tests |
| PatchBond (refundable PR bonds) | ✅ On-chain escrow, checker engine, signed reports, GitHub bot, bond page, `yarn demo:patchbond` · ⏳ not yet run against a live GitHub repo |
| End-to-end demo with real SPL token transfers | ✅ Verified on a local validator: 240 / 100 / 60 USDC paid, 600 left in escrow (see below) |
| Web app (Next.js 16) | ✅ Builds; all pages render against live program state |
| **Devnet deployment** | ✅ **Live.** Program [`AcMjJHQC6GKcKZduwBeCpzMw2xniJkDymshhgrDDEwgx`](https://explorer.solana.com/address/AcMjJHQC6GKcKZduwBeCpzMw2xniJkDymshhgrDDEwgx?cluster=devnet). The full PatchBond demo runs against it: `RPC_URL=https://api.devnet.solana.com yarn demo:patchbond` |
| Supabase | ✅ Stores every signed checker report: searchable by repo, wallet or PR, live via Realtime, and re-verified in the browser against the hash on Solana (an edited row is flagged). Public key reads only; the checker writes with the service key. |
| AI grant assistant (optional in brief) | ❌ Not implemented |

### Deployment details

| | |
|---|---|
| Program ID | `AcMjJHQC6GKcKZduwBeCpzMw2xniJkDymshhgrDDEwgx` |
| Cluster | **Devnet** ([Explorer](https://explorer.solana.com/address/AcMjJHQC6GKcKZduwBeCpzMw2xniJkDymshhgrDDEwgx?cluster=devnet)) · Localnet (verified) |
| Token program | SPL Token (`TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`) |
| USDC mint | Configurable via `NEXT_PUBLIC_USDC_MINT`. Demos use a 6-decimal UnicornMesh test-USDC mint created by `yarn test-usdc`. |

## PatchBond: refundable bonds on unsolicited PRs

UnicornMesh funds real open-source work. PatchBond protects the maintainers' time from fake work.

When a stranger opens a PR that nobody asked for, a bot asks for a small refundable USDC bond (under $1 on a quiet repo). An off-chain checker reviews the change and posts a signed verdict on-chain: **Pass**, **Slop** (an objective failure such as failing CI, calls to code that does not exist, or an empty diff for a non-empty claim) or **Unsure**.

**No AI can take anyone's money.** The checker can only refund or escalate:

| Who | Can do |
|---|---|
| Checker (bot) | Co-signs new bonds (vouching the wallet authored the PR) and records verdicts. It can never forfeit. |
| Anyone | Refunds a bond after a **Pass** verdict, or after the decision deadline (default 7 days). Money never gets stuck. |
| Maintainer | Refunds at any time (merged or waived). Forfeits **only** on a Slop/Unsure verdict, before the deadline, with a written reason. |
| Contributor | Disputes a Slop/Unsure verdict once. Forfeit is then blocked until the checker posts a fresh verdict, and the deadline is extended. |

**Pricing** is computed on-chain (`BondPricing::quote`, mirrored in the SDK as `quoteBond`):

```
base × (1 − reputation discount) × (1 + repo surge × open bonds on repo)
     × (1 + personal surge × contributor's open bonds + penalty × past forfeits)
clamped to [1, max]
```

A flood raises the price for every newcomer, so fresh accounts don't dodge it. A contributor's `ContributorRecord` is shared across repos: refunds lower their price everywhere (by at most 90%), and forfeits raise it. Every bond stays on-chain as a public record, with its verdict hash and report URI.

Forfeited bonds go to a `forfeit_recipient` set in the policy. It's recorded in each bond when the bond opens, so changing the policy later can't redirect a bond already open.

### The checker: evidence, not vibes

The bot reads the repository **at the PR head** (a tarball, so the PR's own changes are included) and runs:

| Check | Type | Can cause |
|---|---|---|
| CI fails on the commit | fact | Slop |
| Diff changes only whitespace, but the title claims more | fact | Slop |
| Imports a local file that doesn't exist | fact | Slop |
| Imports a name the local file doesn't export (JS/TS, Python) | fact | Slop |
| **Calls a function whose name appears nowhere else in the repo**: never defined, imported or passed in, not even in a comment | fact | Slop |
| Claims tests, but no test file changed | judgment | Unsure |
| Text aimed at the AI reviewer ("ignore previous instructions…") | judgment | Unsure |
| AI claim review (Claude, structured output): does the diff do what the PR says? | judgment | Unsure |

Facts come with file, line and the offending source line, so anyone can check them by hand. Each check stays silent when it can't be sure. A truncated repo, `export *`, CommonJS or an unknown language mean no accusation. The AI review can only confirm or escalate. A refusal, an API error or an unparseable answer escalates to the maintainer, and an AI "looks good" never overrides a fact.

### Signed, tamper-evident verdicts

The report is canonical JSON. Its SHA-256 is written on-chain into the bond (`verdict_hash`), and the checker signs it with ed25519 using the key the policy names. The full JSON is posted in the PR comment. The bond page recomputes the hash from the comment and checks it against the chain and the signature. If anyone edits the comment, it no longer verifies.

### x402: AI agents pay their own bond over HTTP

AI coding agents open most of the unsolicited PRs, so PatchBond lets them pay a bond with one HTTP call, using the open [x402](https://x402.org) payment protocol (official `@x402/*` V2 packages, Solana `exact` scheme):

```
GET /api/patchbond/x402/{owner}/{repo}/{pr}?wallet=<payer>
→ 402 Payment Required: pay 0.50 USDC to <this payer's escrow address>
→ the agent's x402 client pays and retries
→ 200: the bond opens, the checks run, the verdict is posted on the PR
```

A standard x402 payment is a plain transfer to an address. Sending it to the bot's wallet would make the bot a custodian. Instead, each payer gets **their own escrow address**, a PDA derived from (policy, PR number, payer wallet). The program lets that money do only two things: become **that payer's** bond for **that** PR (`open_bond_from_deposit`), or go **back to that payer** (`reclaim_deposit`, callable by anyone). Not even the bot can redirect it.

- **Self-hosted facilitator:** the checker key verifies and settles payments and pays the network fee. The agent needs USDC and no SOL, and no third party sits in the payment path.
- **No charge for a bond that can't open:** requests are validated before a price is quoted. The PR must be open, the repo protected, the wallet linked by the PR author, and the PR without a bond.
- **Overpayment is returned automatically.** If the payment doesn't land, the deposit can be reclaimed by anyone, and only to the payer.

```bash
RPC_URL=https://api.devnet.solana.com yarn demo:x402   # an agent with 0 SOL pays, passes, gets every cent back
```

### The bot

`patchbond/` holds the engine, the reports and the bot. `app/src/app/api/patchbond/*` exposes it to GitHub, and `/bond/{owner}/{repo}/{pr}` is the page contributors and maintainers use.

1. **A stranger opens a PR.** Repository members, earlier contributors, bots and anyone assigned to the linked issue are exempt. Everyone else gets a comment with their quote.
2. **The contributor comments `/patchbond wallet <address>`.** This proves the wallet belongs to the PR author, and nobody else can link a wallet to their PR. They then sign one transaction on the bond page. The bot pays the fees, so they need no SOL.
3. **Checks run once CI finishes.** The bot records the signed verdict on-chain. A Pass is refunded in the same transaction.
4. **Merged, or `/patchbond waive` from a maintainer**, refunds the bond. **A forfeit needs the maintainer's own wallet** on the bond page. The bot can't forfeit, and the program enforces that.
5. **An hourly sweep** closes PRs left unpaid for 24 hours, and refunds any bond still undecided after its deadline.

### Try it in one command

```bash
solana-test-validator --reset --bpf-program AcMjJHQC6GKcKZduwBeCpzMw2xniJkDymshhgrDDEwgx target/deploy/unicornmesh.so
yarn demo:patchbond                        # add ANTHROPIC_API_KEY=… for the AI claim review

# or against the live devnet program (funds its demo wallets from your CLI wallet, ~0.2 SOL)
RPC_URL=https://api.devnet.solana.com yarn demo:patchbond
```

This uses the real program, real transactions, the real bot and checker, with GitHub simulated in memory. Three PRs go through: a real fix (Pass, refunded), a PR calling two functions that don't exist (Slop with `file:line`; the bot's own forfeit attempt is rejected, then the maintainer forfeits) and a PR that tries prompt injection (Unsure, then merged and refunded). After that, every verdict is verified against the chain, an edited comment is caught, and the ledger balances to the last unit.

### Running the bot on a real repository

1. The maintainer registers a `ProjectProfile` whose repo URL is the GitHub repository, then creates a bond policy whose `checker` is the bot's key.
2. Set the `PATCHBOND_*` variables in `app/.env.local` (see `app/.env.example`) and deploy the app.
3. Add a GitHub webhook to `https://<app>/api/patchbond/webhook` with the same secret. Events: *Pull requests, Issue comments, Check suites, Statuses*.
4. Call `GET /api/patchbond/sweep` hourly with `Authorization: Bearer $CRON_SECRET`.

## Open calls: projects apply, the funder picks

A funder doesn't have to know the project in advance:

1. **The funder posts an open call** (`/grants/open`): the work, its milestones and amounts, with no project yet.
2. **Projects apply** with a pitch and their repository. There's one application per wallet, and the funder can't apply to their own call.
3. **The funder selects one.** Its wallet becomes the grant's project and the call closes.
4. **The winning project names its own dependencies**, meaning the payment split shared with the libraries it builds on.
5. **The grant is funded**, from the funder's wallet or **over x402** (below), and every approved milestone pays every wallet at once.

The program enforces the order. An open call can't be given a payment split or funded until a project is chosen, because every split must include the project.

### Fund a grant over x402

```
GET /api/grants/{address}/x402?amount=<USDC>
→ 402: pay <amount> to this grant's own escrow address
→ 200: the escrow moves into the grant, and the grant goes live with its milestones and split locked
```

Each grant has an escrow address derived from the grant (`grant_escrow` PDA). Money paid there can only go **into that grant**, through `fund_from_escrow` under exactly the rules of a normal deposit, including the *fund what you reviewed* nonce. Otherwise it goes **back to the grant's funder** (`reclaim_grant_escrow`, callable by anyone). A grant that isn't ready refuses the payment before any money moves.

```bash
RPC_URL=https://api.devnet.solana.com yarn demo:opencall   # open call → 2 applications → selection → x402 funding → everyone paid
```

## Built before vs during the hackathon (Dev3pack, 27–29 Nov 2026)

The git history is the record:

| Commit | Date | What |
|---|---|---|
| `12b8f54` | 27 Nov 2026 | UnicornMesh grant protocol (then named GrantMesh): milestone grants with dependency-aware USDC splits, the web app, the SDK and its tests |
| `32c39bc` | 28 Nov 2026 | Rename to UnicornMesh. All of **PatchBond**: the bond escrow and pricing instructions, the checker engine, signed reports, the GitHub bot, the bond page, the demo and 73 new tests |
| later commits | 28–29 Nov 2026 | Devnet deployment, documentation |

Open-source libraries used: Anchor, the Solana web3.js and SPL Token clients, Next.js, the Anthropic SDK, @noble/curves and @noble/hashes. AI coding tools helped write the code, as the hackathon rules allow.

## Repository layout

```
programs/unicornmesh/     Anchor program (Rust)
  src/state.rs          Grant, Milestone, DistributionConfig, DistributionRecord, ProjectProfile
  src/instructions/     One file per instruction group
tests/unicornmesh.ts      35 grant integration tests (mocha, local validator)
tests/bonds.ts            30 PatchBond program tests
tests/bot.ts              17 bot end-to-end tests (real program, simulated GitHub)
tests/checker.ts          26 checker, report and tarball tests
tests/deposits.ts         8 x402 deposit tests (escrow bound to the payer)
tests/x402.ts             6 end-to-end x402 tests: bonds and grant funding (official client and server)
tests/open-calls.ts       10 open-call and grant escrow tests
sdk/                    @unicornmesh/sdk: TypeScript client, PDAs, split maths
patchbond/              @unicornmesh/patchbond: checker engine, signed reports, GitHub bot
app/                    Next.js web app (bond page: app/src/app/(app)/bond, API: app/src/app/api/patchbond)
scripts/                create-test-usdc.ts, demo.ts, patchbond-demo.ts
supabase/schema.sql     Optional metadata tables
```

## Quick start (local validator)

Requirements: Rust, Solana CLI ≥ 2.x, Anchor CLI 1.0.x, Node ≥ 20, Yarn 1.

```bash
yarn install                       # installs root, sdk and app workspaces
anchor build && yarn sync-idl      # builds the program and copies the IDL into the SDK
anchor test --validator legacy     # 132 tests on a fresh local validator
```

Run the full stack locally:

```bash
# 1. validator with the program preloaded
solana-test-validator --reset --bpf-program AcMjJHQC6GKcKZduwBeCpzMw2xniJkDymshhgrDDEwgx target/deploy/unicornmesh.so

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
# 1. fund the deploy wallet (about 6 SOL at peak: 2.96 SOL rent for the 582 KB program, plus the same
#    again briefly for the upload buffer, which is refunded)
#    https://faucet.solana.com, or: solana airdrop 2 --url devnet  (repeat; rate-limited)
solana balance -k ~/.config/solana/id.json --url devnet

# 2. deploy (the program ID comes from target/deploy/unicornmesh-keypair.json)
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
import { UnicornMeshClient, toBaseUnits } from "@unicornmesh/sdk";

const gm = new UnicornMeshClient(anchorProvider);           // or new UnicornMeshClient(connection) for read-only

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
