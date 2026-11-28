# Security model

UnicornMesh holds funds in escrow, so its main job is to make sure money can only leave the vault in the ways everyone agreed to up front. This document covers each control, where it is enforced, and which test covers it.

> **Status:** hackathon MVP. **Not audited.** Do not use it with real funds on mainnet.

## Trust assumptions

| Actor | Can | Cannot |
|---|---|---|
| Funder (`grant.authority`) | Create milestones and splits while in Draft, deposit, cancel, withdraw surplus or remaining funds | Change recipients after funding; cancel while an approved milestone is unpaid, while work is awaiting review, or before the project's resubmission window ends; stall a review past the review window; withdraw funds still owed to unpaid milestones |
| Approver (`grant.approver`) | Approve, reject or request changes on a *submitted* milestone | Approve a milestone that wasn't submitted, approve twice, or choose where the money goes |
| Project (`grant.project`) | Propose splits while in Draft, submit evidence | Approve its own work; change the split after funding |
| Anyone | Crank `release_milestone_funds` on an approved milestone | Redirect funds. Every destination is checked against the committed config. |
| Off-chain (UI, Supabase, AI) | Display and index | Approve, pay or alter anything. They are never consulted by the program. |

## Controls

| Requirement | Enforcement | Test (`tests/unicornmesh.ts`) |
|---|---|---|
| PDA seed validation | Every account is derived from `seeds` and `bump`: the grant from `(funder, grant_id)`, the vault from the grant, milestones from `(grant, index)`, and the distribution and record from the milestone. The release instruction re-derives the milestone and distribution PDAs and checks `has_one = grant` and `has_one = milestone`. | all |
| Account ownership | Anchor `Account<T>` checks the owner and discriminator. Raw recipient accounts in `remaining_accounts` are checked for `owner == spl_token::ID` before deserialising. | *rejects a release whose recipient accounts do not match* |
| Funder / approver / project authority | `has_one = authority`, `has_one = approver`, `has_one = project`, plus a funder-or-project constraint on `register_distribution`. | *rejects approval by anyone other than the approval authority*, *only the project can submit evidence*, *rejects distribution changes from unrelated wallets* |
| Token mint validation | `has_one = mint` on the grant. Funder, vault and recipient token accounts must have `mint == grant.mint`. The mint must have 6 decimals. Transfers use `transfer_checked`. | *rejects a deposit from a token account with the wrong mint*, *rejects a non-6-decimal mint* |
| Token account validation | Funder token account `owner == signer`. Vault is pinned by `has_one = vault`. Each recipient token account `owner == recipient.wallet`, is writable, and is not the vault. | *rejects a release whose recipient accounts…* |
| Allocation validation | 1–8 recipients, each `bps > 0`, Σ bps **== 10,000** (so it can't exceed 100%), no duplicate wallets, and the funded project must be present with the `Project` role. | *rejects allocations that do not sum…*, *above 10,000 bps*, *zero allocations and duplicate wallets*, *requires the funded project…* |
| Grant balance checks | Activation requires deposits ≥ Σ milestone amounts. Release checks both the ledger (`deposited − released − withdrawn ≥ amount`) and the actual `vault.amount ≥ amount`. Active withdrawals are limited to surplus over outstanding commitments. | *rejects a deposit that does not cover…*, *only lets the funder withdraw surplus while active* |
| State-transition validation | Explicit enums. Every handler checks the current state (`Draft`, `Active`, `Submitted`, `Approved`, and so on). Release checks `Approved` in an account constraint, before anything else runs. | *blocks approval before submission*, *blocks release before approval*, *cancelled grants cannot accept submissions* |
| Duplicate distribution prevention | Two independent guards: (1) milestone status becomes `Paid` before any CPI; (2) the `DistributionRecord` PDA is unique per milestone, and the handler refuses to overwrite one already written. | *prevents paying the same milestone twice* |
| Rejected milestones never pay | `Rejected` is terminal. Release requires `Approved`. | *a rejected milestone releases no money* |
| Recipient changes after funding | `register_distribution` requires `Draft`. The first deposit moves the grant to `Active`. | *blocks recipient changes after funding* |
| Front-running a split change before funding | Every config change bumps `config_nonce`. The first `deposit_funds` must pass the nonce the funder reviewed, otherwise `ConfigChanged`. | *rejects a deposit made against a stale configuration nonce*, *lets the project propose a new split…* |
| Safe cancellation and refunds | Cancel is blocked while `approved_unpaid > 0`, so approved work is always payable. Release is permissionless, so the project can collect. After cancel or completion, only the funder can withdraw, and only the ledger balance. | *blocks cancellation while an approved milestone is unpaid, then refunds the rest* |
| Review deadlines | Cancel is also blocked while `submitted_count > 0` and until `resubmit_deadline`. After `review_window_secs`, anyone can auto-approve a submission. | *blocks cancellation while submitted work awaits review*, *blocks request-changes-then-cancel…*, *lets anyone auto-approve and pay out once the approver misses the window* |
| Integer overflow | Every arithmetic operation uses `checked_*`. The split multiply runs in `u128`. `overflow-checks = true` in release builds. No floating point anywhere on-chain. | *assigns rounding dust to the project* |

## Re-entrancy and CPI

- The program makes CPIs only to the SPL Token program (`transfer_checked`), a fixed and trusted program ID checked by `Program<'info, Token>`. No arbitrary-program CPIs.
- **Checks, effects, interactions:** in `release_milestone_funds`, every validation runs first, then all state changes (status `Paid`, totals, counters, record) are written, and only then do the transfers happen. Solana doesn't allow re-entering the calling program through SPL Token anyway, but the ordering means a failed transfer reverts everything atomically and leaves no partial state.
- The vault's authority is the grant PDA. It signs with `[b"grant", authority, grant_id, bump]`, using the stored bump.

## Known risks and limitations

- **Unaudited.** The code has an extensive test suite but no external review.
- **Single-key approver.** A compromised approver key can approve submitted milestones, but can only pay the pre-committed recipients. Use a multisig (for example, Squads) as the approver.
- **Upgradeable program.** Whoever holds the upgrade authority could change the rules. For production, transfer it to a multisig or make the program immutable.
- **Lost recipient keys.** Locked recipients can't be changed, so a share sent to a lost key is unrecoverable. This is the deliberate cost of having no admin override.
- **Evidence is self-reported.** URIs and notes come from the project. The SHA-256 makes the off-chain document tamper-evident, but a human must review the work.
- **Supabase writes are unauthenticated in the MVP.** Every row can be checked against chain state (hash, signature), and the program never reads Supabase. Add wallet-signed auth before production.
- **Faucet.** `/api/faucet` holds a devnet mint authority in server environment variables. It refuses to run on mainnet.

## Secrets

- No private keys are in the repository or the browser bundle. Devnet keys generated by scripts are written to `.keys/`, which is gitignored.
- `FAUCET_SECRET_KEY` is read only by a server route and must never be prefixed `NEXT_PUBLIC_`.

## Reporting

Please open a private security advisory on the GitHub repository rather than a public issue.
