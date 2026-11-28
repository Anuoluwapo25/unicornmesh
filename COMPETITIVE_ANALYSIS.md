# UnicornMesh: Competitive Analysis

*Research date: 27 November 2026. Sources are cited inline. Claims marked **[unverified]** could not be confirmed from a primary source during research. Projects change quickly, so re-check before quoting any of this externally.*

**UnicornMesh in one line:** an Anchor program on Solana where a funder escrows USDC in a PDA, defines milestones, and each milestone carries a basis-point split between the main project and the maintainers of its registered upstream dependencies. On approval, the split is executed on-chain. Recipients are locked once funded. Supabase holds metadata only.

---

## GrantFox

**What it implements.** A contribution platform with two tracks: *OSS Contributions*, where maintainers list issues and request reward budgets and contributors are rewarded, and *UX Bounties*, where testers are paid for product feedback. It also has Events, reputation tiers, flagging/strikes and disputes, with GrantFox as admin and dispute resolver ([grantfox.xyz](https://grantfox.xyz), [docs index](https://docs.grantfox.xyz/llms.txt)). The site reports about $201k USDC distributed ([grantfox.xyz](https://grantfox.xyz)).

**Architecture and chain.** Stellar. "GrantFox rewards are currently processed through the Stellar network" in USDC to non-custodial Stellar wallets ([Wallets & Payments](https://docs.grantfox.xyz/key-concepts/wallets-and-payments.md)). The GitHub org describes it as an "open-source collaboration hub on the Stellar ecosystem". The `GrantFox` repo is Next.js/TypeScript with Supabase and Prisma, and it references the Trustless Work escrow API ([GrantChain/GrantFox](https://github.com/GrantChain/GrantFox)).

**Escrow, milestones, recurring funding, dependencies.** The repo describes "smart escrows for milestone-based funding" through Trustless Work, but its README labels that integration "Not necessary yet" ([repo](https://github.com/GrantChain/GrantFox)). The public docs do not mention escrow or milestones; payments go to a user's primary wallet ([Wallets & Payments](https://docs.grantfox.xyz/key-concepts/wallets-and-payments.md)). **[Unverified]** whether production payouts use on-chain escrow or a GrantFox-operated wallet. No recurring funding or dependency distribution was found.

## Drips

**What it implements.** Streaming and splitting of ERC-20 tokens for open-source funding, with "built-in dependency splitting" ([docs](https://docs.drips.network)). Its main features are:
- **Drip Lists:** up to 200 recipients, each a GitHub repo, an address or another list.
- **Project splits:** maintainers forward a percentage of their income to dependencies, so funding flows through a dependency tree. Unclaimed repos can still receive funds.
- **RetroPGF rounds.**
- **Drips Wave:** a points-based recurring bounty cycle, launching with the Stellar ecosystem in January 2026.

([docs](https://docs.drips.network), [llms-full.txt](https://docs.drips.network/llms-full.txt))

**Architecture and chain.** Solidity contracts built with Foundry and checked with Slither, described as "an EVM blockchain protocol for streaming and splitting ERC-20 tokens" ([contracts](https://github.com/drips-network/contracts)). The rest of the stack is a Svelte app, an event indexer (`dripfeed`), a transaction relay, and `gardener`, which ranks dependencies by graph centrality ([org](https://github.com/drips-network)). Deployments include Ethereum mainnet, plus Filecoin, Optimism and Metis ([claim docs](https://docs.drips.network/get-support/claim-your-repository/), [Radworks RGP-29](https://community.radworks.org/t/request-for-comments-rfc-rgp-29-migrate-drips-oracle-to-lit-protocol/3710)). To claim a repo, the owner adds a `FUNDING.json` file with a per-network `ownedBy` address, and a Lit Protocol proof is verified on-chain ([claim docs](https://docs.drips.network/get-support/claim-your-repository/)). The oracle provider has changed several times (Chainlink AnyApi, Gelato, Lit) ([RGP-29](https://community.radworks.org/t/request-for-comments-rfc-rgp-29-migrate-drips-oracle-to-lit-protocol/3710)). There is no Solana deployment.

**Escrow, milestones, recurring funding, dependencies.**
- **Recurring:** native. Funders can send per-second streams that they can pause or top up.
- **Dependencies:** native and percentage-based, with up to 200 split receivers. Splitting can be triggered by anyone and recipients then collect, so payouts are pull-based. Lists settle monthly on mainnet and daily on other chains. The protocol charges no fees ([llms-full.txt](https://docs.drips.network/llms-full.txt)).
- **Escrow and milestones:** none. List owners "can change recipients at any time" ([Drip Lists](http://docs.drips.network/support-your-dependencies/overview/)).

**Drips is the closest prior art to UnicornMesh's dependency splits. It is on EVM and has been live for years.**

## POTLOCK

**What it implements.** Pots (quadratic-funding rounds with matching pools), direct donations, campaigns, a project registry and sybil-resistance providers ([potlock.org](https://potlock.org)). The site lists donations across 29 chains, including Solana ([potlock.org](https://potlock.org)).

**Architecture and chain.** Six Rust contracts on NEAR under MIT licence, with an audits folder ([potlock/core](https://github.com/potlock/core)). Other repos include a Next.js app, a Django indexer and a GrantPicks monorepo targeting Stellar and NEAR ([org](https://github.com/potlock)). **[Unverified]** how non-NEAR donations settle, for example whether they are bridged or handled through intents.

**Escrow, milestones, recurring funding, dependencies.** A pot holds its matching pool on-chain. Payouts are computed off-chain, set on-chain by the chef or an admin, then held through a one-week cooldown in which anyone can file a challenge before funds are paid out. Chef fees, referral fees and protocol fees are set in basis points ([pot docs](https://github.com/PotLock/docs/blob/main/contracts/pot-live.md)). There are no milestones, recurring funding or dependency splits. An admin "emergency" method can overwrite pot configuration ([pot docs](https://github.com/PotLock/docs/blob/main/contracts/pot-live.md)).

## Octasol

**What it implements.** A Solana bounty platform for GitHub issues, plus a "Dev ID" proof-of-work profile verified with Reclaim Protocol ([Octasol/octasol](https://github.com/Octasol/octasol)).

**Architecture and chain.** Next.js/TypeScript, Prisma with PostgreSQL, GitHub OAuth, and Rust/Anchor for the escrow. The README says "Our smart contracts are under development and will be available soon" ([repo](https://github.com/Octasol/octasol)). A pull request (#52) describes a devnet USDC escrow program with GitHub-bot automation ([mirror of PR #52](https://github-users.yhajoa.workers.dev/Octasol/octasol/pull/52)). **[Unverified]** whether it has been merged or deployed to mainnet.

**Escrow, milestones, recurring funding, dependencies.** Funds are escrowed per issue, released to the contributor on merge, and refunded if the PR is closed ([repo](https://github.com/Octasol/octasol)). Each bounty has a single recipient. There are no milestones, recurring funding or dependency splits.

## Other relevant protocols

**Streamflow (Solana; also Aptos, Sui and EVM).** Token locks, vesting streams with cliffs and auto-withdrawal, Merkle airdrops, staking, and peer-to-peer escrow. Its help centre lists recurring "Payouts". "Protocol programs are immutable on mainnet" ([developer docs](https://developers.streamflow.finance/docs/overview/what-is-streamflow), [help centre](https://docs.streamflow.finance/)). Audits by FYEO and OPCODES are reported for Solana, and Neodyme audited the [protocol repo](https://github.com/streamflow-finance/protocol) ([Neodyme report](https://neodyme.io/reports/Streamflow-Protocol.pdf)). Streamflow is an escrow and time-release primitive, not an open-source funding product. **[Unverified]** whether a single stream can split to multiple recipients.

**Superteam Earn (Solana).** A bounty, project and grants marketplace. Next.js, MySQL/Prisma, Privy wallets, AGPL-3.0 ([SuperteamDAO/earn](https://github.com/SuperteamDAO/earn)). Payouts are largely off-protocol: for Superteam-sponsored listings a lead sends a payment form and pays within 7 days, and external sponsors pay to the winner's linked wallet ([FAQ](https://docs.superteam.fun/the-superteam-handbook/community/faqs/superteam-earn-faq)). A changelog entry dated 31 March 2025 mentions "Native Grant Onboarding and Tranches" ([changelog](https://superteamdao.notion.site/Superteam-Earn-Changelog-faf0c85972a742699ecc07a52b569827)). **[Unverified]** whether tranches are enforced on-chain. A third-party claim that Earn uses escrow is also **[unverified]**.

**Realms / SPL Governance (Solana).** DAO treasuries where spending runs through proposals with configurable voting and hold-up time ([SPL Governance README](https://github.com/solana-labs/solana-program-library/blob/governance-v3.1.0/governance/README.md)). Many Solana DAO grants are paid this way, as a single transfer per proposal. It has no native milestone or dependency concept; milestones are approximated with sequential proposals. **[Unverified]** that this is common practice.

**Gitcoin / Allo v2 (EVM, for contrast).** A registry, pools and pluggable allocation strategies: QF, direct grants, RFP, and milestone-based tranches through v2.1 extensions ([Allo v2 intro](https://gitcoin.co/blog/introducing-allo-v2), [Allo research](https://gitcoin.co/research/allo-protocol-ecosystem-analysis)). One Gitcoin page says Allo entered maintenance mode after Grants Stack was wound down in May 2025 ([Allo app page](https://gitcoin.co/apps/allo-protocol)). **[Unverified]** current status.

*Zebec was not assessed: no primary source was checked.*

---

## Comparison table

| | Chain | On-chain escrow | Milestones | Recurring | Dependency split | Multi-recipient split per payout | Recipient immutability |
|---|---|---|---|---|---|---|---|
| **UnicornMesh** (planned) | Solana | Yes (PDA, USDC) | Yes | No (v1) | Yes, bps per milestone | Yes | Locked after funding |
| **GrantFox** | Stellar | Partial, via Trustless Work **[unverified in prod]** | Claimed in repo | No | No | No | n/a |
| **Drips** | Ethereum, Filecoin, OP, Metis | No (streams/balances) | No | Yes (streams) | **Yes**, up to 200 receivers | Yes | No: owners can edit |
| **POTLOCK** | NEAR (+ multichain donations) | Matching pool only | No | No | No | QF payouts to many projects | Admin can overwrite config |
| **Octasol** | Solana (devnet) | Per-bounty **[unverified on mainnet]** | No | No | No | No | n/a |
| **Streamflow** | Solana and others | Yes (time-based) | Time-based only | Yes (vesting/payouts) | No | **[Unverified]** | Configurable cancel rules |
| **Superteam Earn** | Solana | **[Unverified]** | Tranches **[unverified on-chain]** | No | No | No | n/a |
| **Realms** | Solana | DAO treasury | Via sequential proposals | No | No | Via multi-instruction proposals | Governed |
| **Allo v2** | EVM | Pool contracts | Yes (v2.1 extension) | No | No | Strategy-dependent | Strategy-dependent |

---

## 4. What UnicornMesh can realistically differentiate on

These are framed as positioning, not firsts. Drips already pays dependencies on EVM, and Allo has milestone tranches on EVM.

1. **Combining milestones with a dependency split in one escrow.** None of the projects reviewed puts funder-approved milestones *and* a per-milestone dependency split in the same contract. Drips has splits without milestones; Allo and GrantFox have milestones without dependency splits. This is a narrow but defensible combination.
2. **Solana-native USDC with push settlement.** Drips needs a settlement cycle and a collect step. UnicornMesh can split and transfer in the approval transaction, at Solana fees. That is a concrete UX gain over cycle-based splitting.
3. **Recipients that cannot be changed after funding.** Drips list owners can change recipients, and POTLOCK admins can overwrite configuration. Locking recipients gives funders a stronger guarantee, at the cost of flexibility (see risks).
4. **A credible Solana slot for this pattern.** Solana's existing tools are bounty boards (Octasol, Superteam Earn), time-based release (Streamflow) or general governance (Realms). Funders who are already on Solana have no obvious grant-plus-dependency option today. **[Unverified]**: we did not survey all Solana grant tooling.
5. **Composability with existing tools rather than competing with them.** For example, a milestone could release into a Streamflow vesting stream, or a Realms DAO could be the approving funder through CPI or a multisig signer.

## 5. Features to adapt rather than copy

- **Drips' arbitrary-depth dependency trees.** Recursive splitting is gas-heavy and hard to reason about, and Solana's per-transaction compute and account limits make it worse. Cap UnicornMesh at a flat list of direct dependencies per milestone, with a small `MAX_RECIPIENTS` such as 8 to 16. Deeper dependencies can opt in by being registered projects themselves.
- **Drips' repo claiming through an oracle and `FUNDING.json`.** It is well designed but operationally heavy: the oracle provider has been migrated at least twice. Copying it means taking on a GitHub-ownership oracle. Start with signed wallet registration plus off-chain verification recorded in metadata, and be explicit that on-chain ownership proof is out of scope.
- **Funding unclaimed recipients (Drips).** Escrowing for unclaimed parties creates stuck funds. If it is supported, add an explicit claim deadline and a path back to the funder.
- **POTLOCK's off-chain payout calculation with an admin "emergency" overwrite.** This conflicts with UnicornMesh's "locked recipients" promise. If an admin escape hatch exists, it must be scoped (for example, refund only), time-locked and documented.
- **Bounty-board flows (Octasol, Superteam Earn, GrantFox UX Bounties).** Single-recipient, merge-triggered release is a different product. Do not let the UI drift into issue bounties.
- **Streamflow-style cancellation flags.** Copying "sender can cancel" semantics into milestone escrow undermines recipients. Define precisely when a funder can reclaim funds, such as after a milestone deadline or by mutual cancellation.
- **QF and matching (POTLOCK, Allo).** QF is sybil-sensitive and needs identity infrastructure. It is out of scope unless partnered.

## 6. Technical risks and opportunities

**Risks**
- **Rounding in basis-point splits.** Integer division leaves dust. Assign the remainder deterministically (for example, to the main project), and assert that the sum of transfers equals the milestone amount and that the basis points sum to 10,000.
- **Compute and account limits.** Each recipient adds a token account to the approval transaction, so many recipients can exceed account or compute limits. Bound the recipient count. Consider a pull-claim fallback (Drips' model) for large lists.
- **Missing or invalid recipient ATAs.** A transfer fails if a recipient's associated token account is absent. Either create ATAs idempotently in the transaction, with the funder paying rent, or record a claimable balance.
- **Locked recipients versus real life.** Maintainers lose keys and projects get abandoned or forked. Immutability with no recovery path will strand funds. Plan a narrow, auditable route: a recipient-signed address rotation, or refund-to-funder after a timeout.
- **Single-approver trust.** "Funder approves" makes the funder the sole oracle, with no dispute mechanism. GrantFox and POTLOCK both added dispute or challenge windows. Consider an optional challenge period or a neutral arbiter role.
- **Off-chain metadata integrity.** If Supabase holds milestone descriptions, store a content hash on-chain so the record cannot be silently edited.
- **USDC mint assumptions.** Pin the mint. Decide explicitly on Token-2022 and on handling USDC freeze authority.
- **Upgrade authority.** Streamflow's mainnet programs are immutable. An upgradeable UnicornMesh program weakens the "locked" guarantee, so publish the upgrade-authority policy (multisig or time-lock).
- **Audit.** Every comparable live protocol (Drips, POTLOCK, Streamflow) has published audits or audit folders. Plan for one before mainnet funds.

**Opportunities**
- Interoperate with Drips: accept a `FUNDING.json`-style dependency manifest so maintainers declare dependencies once, rather than inventing a new format.
- Use `gardener`-style graph ranking ([drips-network](https://github.com/drips-network)) off-chain to *suggest* split percentages that funders then confirm.
- Integrate a Realms or Squads multisig as the funder or approver for DAO grants.
- Release a milestone into a Streamflow vesting stream for teams that want gradual payout.
- Index events (as Drips does with `dripfeed`) for public, verifiable dependency-funding dashboards.
