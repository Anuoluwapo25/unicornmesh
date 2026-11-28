# UnicornMesh architecture

UnicornMesh is a Solana program plus a web app for funding open-source work through milestone grants. When a milestone is approved, the program pays the funded project and the upstream dependencies it registered, using percentages committed before any money moved.

```
            ┌───────────────────────── Next.js app (app/) ─────────────────────────┐
 Wallet ───▶│ Dashboard · Create grant · Grant detail · Review · My funding · Network│
            └──────────────┬───────────────────────────────┬────────────────────────┘
                           │ @unicornmesh/sdk (sdk/)         │ optional metadata
                           ▼                               ▼
              ┌────────────────────────────┐      ┌─────────────────┐
              │ UnicornMesh Anchor program    │      │ Supabase         │
              │ (programs/unicornmesh)        │      │ evidence docs,   │
              │  source of truth for money, │      │ activity index   │
              │  approvals, recipients      │      │ (never authority)│
              └──────────────┬─────────────┘      └─────────────────┘
                             │ CPI: SPL Token transfer_checked
                             ▼
                 PDA vault (USDC token account)
```

## On-chain accounts

All accounts are PDAs owned by the program. Every seed includes its parent, so accounts can't be mixed across grants.

| Account | Seeds | Purpose |
|---|---|---|
| `ProjectProfile` | `["project", owner]` | Open-source project registry: name, repo, licence, description, funding need. `owner` is the wallet that receives funds. |
| `Grant` | `["grant", funder, grant_id u64 LE]` | Funder (`authority`), `approver`, `project`, `mint`, `vault`, totals (deposited, released, withdrawn, allocated, forfeited), counters, `status`, `config_nonce`. |
| Vault | `["vault", grant]` | SPL token account. Mint = grant mint, authority = grant PDA. Only the program can sign transfers out. |
| `Milestone` | `["milestone", grant, index u16 LE]` | Title, acceptance criteria, `amount`, `status`, evidence (URI, note, SHA-256), review note, timestamps. |
| `DistributionConfig` | `["distribution", milestone]` | Up to 8 recipients `{wallet, bps, role, label, repo_url}`, `version`, `registered_by`. |
| `DistributionRecord` | `["record", milestone]` | Immutable payout receipt: recipients, amounts, total, config version, executor, slot, timestamp. |

### Distribution configuration is per milestone

The brief asks funders to configure percentages "for each milestone", so each milestone has its own `DistributionConfig`. The UI defaults to one split shared by every milestone, with a per-milestone toggle.

### Why no transaction signature is stored on-chain

A program can't read its own transaction signature. The record stores the `slot`, and the record PDA is created only by the payout transaction. So the first signature returned by `getSignaturesForAddress(recordPda)` is the payout transaction. The UI uses this to link each payout to Solana Explorer.

## Lifecycle

```
Grant:      Draft ──deposit(nonce ok, fully covered)──▶ Active ──all milestones paid/rejected──▶ Completed
              │                                           │
              └───────────── cancel ──────────────────────┴──▶ Cancelled   (blocked while approved_unpaid > 0, submitted_count > 0,
                                                                                 or before resubmit_deadline)

Milestone:  Pending ─submit─▶ Submitted ─approve─▶ Approved ─release─▶ Paid
                ▲                 │ │
                └ request_changes ┘ └─reject─▶ Rejected (amount becomes withdrawable)
```

## Instructions

| Instruction | Signer | Notes |
|---|---|---|
| `register_project` / `update_project` | maintainer | Creates or edits the profile PDA for the signer's wallet. |
| `create_grant` | funder | Creates the grant and the vault. Mint must have 6 decimals. Approver defaults to the funder. |
| `create_milestone` | funder | Draft only. `index` must equal `milestone_count`. Max 16 milestones. Bumps `config_nonce`. |
| `register_distribution` | funder **or** project | Draft only (`DistributionLocked` afterwards). Validates the recipients and bumps `config_nonce`. |
| `deposit_funds` | funder | The first deposit activates the grant. It requires `expected_nonce == config_nonce`, every milestone configured, and deposits ≥ total allocation. Later deposits are top-ups. |
| `submit_milestone` | project | Active grant. Milestone must be `Pending` or `ChangesRequested`. Stores the evidence URI, note and SHA-256. |
| `approve_milestone` / `reject_milestone` / `request_changes` | approver | Active grant. Milestone must be `Submitted`. `request_changes` gives the project one review window to resubmit, during which the funder can't cancel. |
| `auto_approve_milestone` | anyone (permissionless crank) | Milestone must be `Submitted` for at least `review_window_secs` (set at `create_grant`, default 7 days, max 90). Records `Pubkey::default()` as the approver. |
| `release_milestone_funds` | anyone (permissionless crank) | Milestone must be `Approved`. Pays every recipient by CPI and creates the record. |
| `cancel_grant` | funder | Draft or Active. No approved-but-unpaid milestones, none awaiting review, and past `resubmit_deadline`. |
| `withdraw_remaining_funds` | funder | Active: only the surplus above unpaid commitments. Cancelled or Completed: the whole remaining ledger balance. |

### Approval and release: separate instructions, one transaction

`approve_milestone` and `release_milestone_funds` are separate instructions. The SDK's `approveAndRelease` puts them in a single transaction (approve, idempotent ATA creation for each recipient, release), so in practice approval and payout are atomic: either both happen or neither does.

They stay separate on-chain so that:
- an approved milestone can still be paid if the approver's transaction ran out of compute or a recipient ATA was missing. Anyone can crank `release`, and since the recipients were fixed at funding, the caller can't redirect money.
- a funder can't approve work and then cancel to claw the money back. `cancel_grant` is blocked while `approved_unpaid > 0`, and the project can release its own payout.

### Review deadlines protect the project

A funder also can't walk away from finished work. While a milestone is `Submitted`, `cancel_grant` fails. If the approver doesn't respond within the grant's review window, anyone can call `auto_approve_milestone` (the SDK's `autoApproveAndRelease` approves and pays in one transaction). Requesting changes doesn't open a loophole: it sets `resubmit_deadline`, and cancellation stays blocked until the project has had a full window to resubmit. The approver can still reject; a neutral approver (multisig) is the answer to that.

## Split arithmetic

- Percentages are basis points (`u16`, 10,000 = 100%). Each recipient needs `bps > 0` and the total must equal **exactly** 10,000. Exact rather than "≤ 10,000" so no undistributed remainder is left in the vault.
- `share_i = floor(amount × bps_i / 10_000)`, computed in `u128`.
- Rounding dust (`amount − Σ share_i`, at most `n − 1` base units) goes to the first `Project`-role recipient, so `Σ shares == amount` always.
- The SDK's `splitAmount` mirrors this exactly, so UI previews match on-chain results to the base unit.

Example: 400 USDC at 6,000 / 2,500 / 1,500 bps gives 240 / 100 / 60 USDC.

## Off-chain components

| Component | Role | Authority? |
|---|---|---|
| `sdk/` (`@unicornmesh/sdk`) | PDAs, instruction builders, transaction packing, fetchers, split maths | No. Builds transactions; the program enforces everything. |
| `app/` (Next.js 16, Tailwind 4, wallet-adapter) | UI. Reads every account with `getProgramAccounts` and signs with the user's wallet. | No |
| Supabase (`supabase/schema.sql`) | Optional: full evidence documents (checked against the on-chain hash) and an activity index | **No.** The app runs fully without it. |
| `/api/faucet` | Devnet test-USDC faucet. The mint authority key exists only in the server environment. | Only for the test token |

The SDK packs instructions into as few transactions as fit under Solana's 1,232-byte limit, and the wallet signs them all in one prompt (`signAllTransactions`). Creating a 2-milestone grant with a 3-way split takes two transactions and one approval.

## Limitations and future work

- **Single approver key.** For production, set the approver to a Squads multisig. The program accepts any address.
- **No upgrade-authority policy yet.** The devnet deploy is upgradeable by the deployer key.
- **Up to 8 recipients per milestone and 16 milestones per grant**, chosen to stay inside transaction account and compute limits.
- **Recipients are frozen after funding.** If a maintainer loses their key, that share can't be redirected. This is deliberate: there is no admin override.
- **Fetching uses `getProgramAccounts`.** That's fine at hackathon scale. A production deployment should index into Supabase or a Geyser plugin.
- **SPL Token only** (not Token-2022), as the brief recommends. Devnet demos use a UnicornMesh test-USDC mint; Circle's devnet USDC works by setting `NEXT_PUBLIC_USDC_MINT`.
- **No automatic GitHub verification.** Evidence is links plus a hash, reviewed by a human.
- **No AI assistant.** The optional AI grant assistant from the brief is not implemented. If it is added, it must stay advisory: it can't sign, approve or change splits.
