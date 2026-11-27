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
