use anchor_lang::prelude::*;

/// Open-source project profile. Maintainers create one to become discoverable
/// as a grant recipient or as an upstream dependency.
#[account]
#[derive(InitSpace)]
pub struct ProjectProfile {
    /// Maintainer wallet that owns this profile and receives funds.
    pub owner: Pubkey,
    #[max_len(64)]
    pub name: String,
    #[max_len(128)]
    pub repo_url: String,
    #[max_len(24)]
    pub license: String,
    #[max_len(280)]
    pub description: String,
    /// Funding need, in base units of USDC (6 decimals). Informational.
    pub funding_goal: u64,
    pub created_at: i64,
    pub updated_at: i64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum GrantStatus {
    /// Being configured. Milestones and distributions can change.
    Draft,
    /// Funded. Milestones and recipients are locked.
    Active,
    /// Every milestone is paid or rejected.
    Completed,
    /// Cancelled by the funder. Remaining funds can be withdrawn.
    Cancelled,
}

#[account]
#[derive(InitSpace)]
pub struct Grant {
    /// Funder. Deposits, configures, cancels and withdraws.
    pub authority: Pubkey,
    /// Account allowed to approve or reject milestones (defaults to funder).
    pub approver: Pubkey,
    /// Funded project wallet. Submits milestone evidence.
    pub project: Pubkey,
    pub mint: Pubkey,
    pub vault: Pubkey,
    pub grant_id: u64,
    #[max_len(64)]
    pub name: String,
    #[max_len(280)]
    pub description: String,
    #[max_len(128)]
    pub repo_url: String,
    /// Optional off-chain metadata reference (Supabase row, IPFS, etc.).
    #[max_len(200)]
    pub metadata_uri: String,
    pub total_deposited: u64,
    pub total_released: u64,
    pub total_withdrawn: u64,
    /// Sum of all milestone amounts.
    pub total_allocated: u64,
    /// Sum of amounts of milestones that are Rejected (no longer owed).
    pub total_forfeited: u64,
    pub status: GrantStatus,
    pub milestone_count: u16,
    pub configured_count: u16,
    pub paid_count: u16,
    pub rejected_count: u16,
    pub approved_unpaid: u16,
    /// Incremented on every configuration change while in Draft. The funder
    /// passes the nonce they reviewed to `deposit_funds`, so a configuration
    /// change made after review cannot be silently funded.
    pub config_nonce: u32,
    /// Seconds the approver has to review a submission. After that, anyone
    /// can call `auto_approve_milestone`. The same window applies to the
    /// project after a request for changes (see `resubmit_deadline`).
    pub review_window_secs: i64,
    /// Milestones currently in `Submitted`. Cancellation is blocked while > 0,
    /// so a funder cannot cancel and reclaim money for work awaiting review.
    pub submitted_count: u16,
    /// Latest `request_changes` time + review window. Cancellation is blocked
    /// until then, so requesting changes cannot be used to dodge the
    /// submitted-work guard.
    pub resubmit_deadline: i64,
    pub created_at: i64,
    pub activated_at: i64,
    pub bump: u8,
    pub vault_bump: u8,
}

impl Grant {
    /// Funds that are still owed to unpaid, non-rejected milestones.
    pub fn outstanding_commitment(&self) -> Option<u64> {
        self.total_allocated
            .checked_sub(self.total_released)?
            .checked_sub(self.total_forfeited)
    }

    /// Tokens the vault should currently hold according to the ledger.
    pub fn ledger_balance(&self) -> Option<u64> {
        self.total_deposited
            .checked_sub(self.total_released)?
            .checked_sub(self.total_withdrawn)
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum ApplicationStatus {
    Pending,
    Selected,
}

/// A project's application to an open-call grant (one per grant per wallet).
#[account]
#[derive(InitSpace)]
pub struct Application {
    pub grant: Pubkey,
    /// Applicant's wallet. Becomes the grant's project if selected.
    pub applicant: Pubkey,
    #[max_len(128)]
    pub repo_url: String,
    /// Why this project should get the grant, in the applicant's words.
    #[max_len(280)]
    pub pitch: String,
    /// Optional link to a fuller proposal.
    #[max_len(200)]
    pub proposal_uri: String,
    pub status: ApplicationStatus,
    pub created_at: i64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum MilestoneStatus {
    Pending,
    Submitted,
    ChangesRequested,
    Approved,
    Rejected,
    Paid,
}

#[account]
#[derive(InitSpace)]
pub struct Milestone {
    pub grant: Pubkey,
    pub index: u16,
    #[max_len(64)]
    pub title: String,
    #[max_len(280)]
    pub description: String,
    pub amount: u64,
    pub status: MilestoneStatus,
    /// Primary evidence link (GitHub PR or release URL).
    #[max_len(200)]
    pub evidence_uri: String,
    /// Summary of the completed work, written by the project.
    #[max_len(280)]
    pub evidence_note: String,
    /// SHA-256 of the full off-chain evidence document (all links, notes).
    pub evidence_hash: [u8; 32],
    /// Reviewer note on approval, rejection or a request for changes.
    #[max_len(140)]
    pub review_note: String,
    pub approver: Pubkey,
    pub submission_count: u16,
    pub submitted_at: i64,
    pub reviewed_at: i64,
    pub approved_at: i64,
    pub paid_at: i64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum RecipientRole {
    Project,
    Dependency,
    Contributor,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, PartialEq, Eq, Debug, InitSpace)]
pub struct Recipient {
    pub wallet: Pubkey,
    pub bps: u16,
    pub role: RecipientRole,
    #[max_len(32)]
    pub label: String,
    #[max_len(128)]
    pub repo_url: String,
}

/// Distribution rule for one milestone, committed before the grant is funded.
#[account]
#[derive(InitSpace)]
pub struct DistributionConfig {
    pub grant: Pubkey,
    pub milestone: Pubkey,
    #[max_len(8)]
    pub recipients: Vec<Recipient>,
    pub version: u16,
    pub registered_by: Pubkey,
    pub updated_at: i64,
    pub bump: u8,
}

/// Immutable receipt of a milestone payout. Its existence also makes a second
/// payout of the same milestone impossible (the PDA can only be created once).
#[account]
#[derive(InitSpace)]
pub struct DistributionRecord {
    pub grant: Pubkey,
    pub milestone: Pubkey,
    pub milestone_index: u16,
    #[max_len(8)]
    pub recipients: Vec<Pubkey>,
    #[max_len(8)]
    pub amounts: Vec<u64>,
    pub total: u64,
    pub config_version: u16,
    pub executed_by: Pubkey,
    pub executed_at: i64,
    pub slot: u64,
    pub bump: u8,
}

// ═════════════════════════ PatchBond ═════════════════════════
//
// A refundable bond on unsolicited pull requests. A stranger's PR waits until
// they post a small USDC bond. An off-chain checker reviews the change and
// signs a verdict, but it can only *refund* a bond or *escalate* it. Only the
// maintainer can forfeit a bond, only on a Slop or Unsure verdict, and only
// before the decision deadline. After the deadline anyone can refund it.

/// How the required bond is priced. All factors are basis points.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub struct BondPricing {
    /// Price for a first-time contributor on a quiet repo (base units).
    pub base_amount: u64,
    /// Ceiling on any quote, however busy the repo or the contributor.
    pub max_amount: u64,
    /// Added per bond currently open on this repo. A flood raises the price
    /// for every newcomer, so fresh accounts do not dodge it.
    pub repo_surge_bps: u16,
    /// Added per bond this contributor currently has open anywhere.
    pub personal_surge_bps: u16,
    /// Added per bond this contributor has ever had forfeited.
    pub forfeit_penalty_bps: u16,
    /// Removed per bond this contributor has ever had refunded.
    pub reputation_discount_bps: u16,
    /// Cap on the reputation discount (at most 90%).
    pub max_discount_bps: u16,
}

impl BondPricing {
    pub fn is_valid(&self) -> bool {
        self.base_amount > 0
            && self.max_amount >= self.base_amount
            && self.repo_surge_bps <= crate::constants::MAX_SURGE_BPS
            && self.personal_surge_bps <= crate::constants::MAX_SURGE_BPS
            && self.forfeit_penalty_bps <= crate::constants::MAX_SURGE_BPS
            && self.max_discount_bps <= crate::constants::MAX_REPUTATION_DISCOUNT_BPS
    }

    /// Required bond for `c` on a repo with `repo_open` open bonds.
    ///
    /// `base × (1 − discount) × (1 + repo surge) × (1 + personal surge + penalty)`,
    /// clamped to `[1, max_amount]`. Every factor after the discount is ≥ 1,
    /// so capping between steps gives the same result as capping at the end
    /// and keeps the maths inside u128.
    pub fn quote(&self, repo_open: u32, c: &ContributorRecord) -> u64 {
        const BPS: u128 = crate::constants::BPS_DENOMINATOR as u128;
        let max = self.max_amount as u128;
        let discount = (c.refunded as u128 * self.reputation_discount_bps as u128)
            .min(self.max_discount_bps as u128);
        let repo = BPS + repo_open as u128 * self.repo_surge_bps as u128;
        let personal = BPS
            + c.open_bonds as u128 * self.personal_surge_bps as u128
            + c.forfeited as u128 * self.forfeit_penalty_bps as u128;

        let mut v = self.base_amount as u128 * (BPS - discount) / BPS;
        v = (v * repo / BPS).min(max);
        v = (v * personal / BPS).min(max);
        v.max(1) as u64
    }
}

#[account]
#[derive(InitSpace)]
pub struct BondPolicy {
    /// The maintainer's `ProjectProfile` PDA. One policy per project.
    pub project: Pubkey,
    /// Profile owner. The only account that can forfeit a bond.
    pub maintainer: Pubkey,
    /// Key of the off-chain checker (the PatchBond bot). It co-signs new
    /// bonds (vouching the wallet authored the PR) and posts verdicts. It
    /// can never move funds anywhere except back to the contributor.
    pub checker: Pubkey,
    pub mint: Pubkey,
    pub vault: Pubkey,
    /// Where forfeited bonds go. Snapshotted into each bond when it opens.
    pub forfeit_recipient: Pubkey,
    pub pricing: BondPricing,
    /// Time the maintainer has to decide on a bond before anyone can refund it.
    pub decision_window_secs: i64,
    /// When false, no new bonds can be opened. Open bonds are unaffected.
    pub active: bool,
    pub open_bonds: u32,
    /// Sum of open bond amounts. Always equals what the vault holds for bonds.
    pub open_amount: u64,
    pub bond_count: u64,
    pub refunded_count: u64,
    pub forfeited_count: u64,
    pub total_bonded: u64,
    pub total_refunded: u64,
    pub total_forfeited: u64,
    pub created_at: i64,
    pub updated_at: i64,
    pub bump: u8,
    pub vault_bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum BondStatus {
    Open,
    Refunded,
    Forfeited,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum Verdict {
    /// No verdict yet.
    None,
    /// The change does what it claims and CI passes. Anyone may refund.
    Pass,
    /// Objective failures (CI fails, calls code that does not exist, empty
    /// diff for a non-empty claim). The maintainer may forfeit.
    Slop,
    /// The checker could not decide. The maintainer decides.
    Unsure,
}

/// One bond per pull request. Never closed: it is the public record.
#[account]
#[derive(InitSpace)]
pub struct Bond {
    pub policy: Pubkey,
    pub contributor: Pubkey,
    pub pr_number: u64,
    #[max_len(128)]
    pub pr_url: String,
    /// Git commit the bond was opened against.
    pub head_sha: [u8; 20],
    pub amount: u64,
    pub forfeit_recipient: Pubkey,
    pub status: BondStatus,
    pub verdict: Verdict,
    /// SHA-256 of the checker's full signed report.
    pub verdict_hash: [u8; 32],
    #[max_len(200)]
    pub verdict_uri: String,
    pub verdict_count: u16,
    pub verdict_at: i64,
    pub disputed: bool,
    pub disputed_at: i64,
    /// `verdict_count` when the dispute was raised. Forfeit needs a newer one.
    pub verdict_count_at_dispute: u16,
    /// Maintainer's note on refund or forfeit.
    #[max_len(140)]
    pub decision_note: String,
    pub opened_at: i64,
    pub decision_deadline: i64,
    pub closed_at: i64,
    pub closed_by: Pubkey,
    pub bump: u8,
}

/// A contributor's history across every repo. This is the portable
/// reputation: refunds lower their price everywhere, forfeits raise it.
#[account]
#[derive(InitSpace)]
pub struct ContributorRecord {
    pub wallet: Pubkey,
    pub open_bonds: u32,
    pub bonds_opened: u32,
    pub refunded: u32,
    pub forfeited: u32,
    pub total_bonded: u64,
    pub total_refunded: u64,
    pub total_forfeited: u64,
    pub first_bond_at: i64,
    pub last_bond_at: i64,
    pub bump: u8,
}

#[cfg(test)]
mod bond_pricing_tests {
    use super::*;

    fn pricing() -> BondPricing {
        BondPricing {
            base_amount: 500_000, // 0.50 USDC
            max_amount: 20_000_000,
            repo_surge_bps: 2_500,
            personal_surge_bps: 5_000,
            forfeit_penalty_bps: 10_000,
            reputation_discount_bps: 1_000,
            max_discount_bps: 5_000,
        }
    }
    fn who(open: u32, refunded: u32, forfeited: u32) -> ContributorRecord {
        ContributorRecord {
            wallet: Pubkey::default(),
            open_bonds: open,
            bonds_opened: 0,
            refunded,
            forfeited,
            total_bonded: 0,
            total_refunded: 0,
            total_forfeited: 0,
            first_bond_at: 0,
            last_bond_at: 0,
            bump: 0,
        }
    }

    #[test]
    fn newcomer_on_quiet_repo_pays_base() {
        assert_eq!(pricing().quote(0, &who(0, 0, 0)), 500_000);
    }

    #[test]
    fn repo_flood_raises_price_for_everyone() {
        // 4 open bonds × 25% = +100%
        assert_eq!(pricing().quote(4, &who(0, 0, 0)), 1_000_000);
    }

    #[test]
    fn personal_flood_and_forfeits_compound() {
        // 2 open × 50% + 1 forfeit × 100% = +200%
        assert_eq!(pricing().quote(0, &who(2, 0, 1)), 1_500_000);
    }

    #[test]
    fn reputation_discount_is_capped() {
        assert_eq!(pricing().quote(0, &who(0, 3, 0)), 350_000);
        assert_eq!(pricing().quote(0, &who(0, 50, 0)), 250_000);
    }

    #[test]
    fn quote_never_exceeds_max_or_overflows() {
        assert_eq!(pricing().quote(u32::MAX, &who(u32::MAX, 0, u32::MAX)), 20_000_000);
    }

    #[test]
    fn quote_is_never_zero() {
        let mut p = pricing();
        p.base_amount = 1;
        assert_eq!(p.quote(0, &who(0, 50, 0)), 1);
    }

    #[test]
    fn validation() {
        assert!(pricing().is_valid());
        let mut p = pricing();
        p.max_discount_bps = 9_500;
        assert!(!p.is_valid());
        let mut p = pricing();
        p.max_amount = 1;
        assert!(!p.is_valid());
    }
}
