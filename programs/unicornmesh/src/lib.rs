//! UnicornMesh: programmable, dependency-aware grant funding for open source.
//!
//! Funders escrow USDC in a PDA vault and define milestones. Each milestone
//! carries a basis-point split between the funded project and the upstream
//! dependencies it relies on. When the funder's approval authority approves a
//! milestone, the program pays every recipient in one transaction.
//!
//! PatchBond (`instructions::bond`) protects the same projects' review time:
//! strangers post a small refundable USDC bond on unsolicited pull requests.
#![allow(unexpected_cfgs)]
pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("AcMjJHQC6GKcKZduwBeCpzMw2xniJkDymshhgrDDEwgx");

#[program]
pub mod unicornmesh {
    use super::*;

    pub fn register_project(
        ctx: Context<RegisterProject>,
        name: String,
        repo_url: String,
        license: String,
        description: String,
        funding_goal: u64,
    ) -> Result<()> {
        instructions::project::handle_register_project(ctx, name, repo_url, license, description, funding_goal)
    }

    pub fn update_project(
        ctx: Context<UpdateProject>,
        name: String,
        repo_url: String,
        license: String,
        description: String,
        funding_goal: u64,
    ) -> Result<()> {
        instructions::project::handle_update_project(ctx, name, repo_url, license, description, funding_goal)
    }

    pub fn create_grant(ctx: Context<CreateGrant>, args: CreateGrantArgs) -> Result<()> {
        instructions::create_grant::handle_create_grant(ctx, args)
    }

    pub fn create_milestone(
        ctx: Context<CreateMilestone>,
        index: u16,
        title: String,
        description: String,
        amount: u64,
    ) -> Result<()> {
        instructions::create_milestone::handle_create_milestone(ctx, index, title, description, amount)
    }

    pub fn register_distribution(
        ctx: Context<RegisterDistribution>,
        recipients: Vec<Recipient>,
    ) -> Result<()> {
        instructions::register_distribution::handle_register_distribution(ctx, recipients)
    }

    pub fn deposit_funds(ctx: Context<DepositFunds>, amount: u64, expected_nonce: u32) -> Result<()> {
        instructions::deposit_funds::handle_deposit_funds(ctx, amount, expected_nonce)
    }

    pub fn submit_milestone(
        ctx: Context<SubmitMilestone>,
        evidence_uri: String,
        evidence_note: String,
        evidence_hash: [u8; 32],
    ) -> Result<()> {
        instructions::submit_milestone::handle_submit_milestone(ctx, evidence_uri, evidence_note, evidence_hash)
    }

    pub fn approve_milestone(ctx: Context<ReviewMilestone>, note: String) -> Result<()> {
        instructions::review_milestone::handle_approve_milestone(ctx, note)
    }

    pub fn reject_milestone(ctx: Context<ReviewMilestone>, note: String) -> Result<()> {
        instructions::review_milestone::handle_reject_milestone(ctx, note)
    }

    pub fn request_changes(ctx: Context<ReviewMilestone>, note: String) -> Result<()> {
        instructions::review_milestone::handle_request_changes(ctx, note)
    }

    pub fn auto_approve_milestone(ctx: Context<AutoApproveMilestone>) -> Result<()> {
        instructions::review_milestone::handle_auto_approve_milestone(ctx)
    }

    pub fn release_milestone_funds<'info>(
        ctx: Context<'info, ReleaseMilestoneFunds<'info>>,
    ) -> Result<()> {
        instructions::release_milestone_funds::handle_release_milestone_funds(ctx)
    }

    pub fn cancel_grant(ctx: Context<CancelGrant>) -> Result<()> {
        instructions::cancel_grant::handle_cancel_grant(ctx)
    }

    pub fn withdraw_remaining_funds(ctx: Context<WithdrawRemainingFunds>) -> Result<()> {
        instructions::withdraw_remaining_funds::handle_withdraw_remaining_funds(ctx)
    }

    // ───────────── Open calls and escrow (x402) funding ─────────────

    pub fn apply_to_grant(ctx: Context<ApplyToGrant>, repo_url: String, pitch: String, proposal_uri: String) -> Result<()> {
        instructions::open_call::handle_apply_to_grant(ctx, repo_url, pitch, proposal_uri)
    }

    pub fn select_applicant(ctx: Context<SelectApplicant>) -> Result<()> {
        instructions::open_call::handle_select_applicant(ctx)
    }

    /// Moves a grant's escrow (e.g. x402 payments) into the grant as a deposit.
    pub fn fund_from_escrow(ctx: Context<FundFromEscrow>, expected_nonce: u32) -> Result<()> {
        instructions::open_call::handle_fund_from_escrow(ctx, expected_nonce)
    }

    /// Returns a grant's unused escrow to its funder. Anyone may call it.
    pub fn reclaim_grant_escrow(ctx: Context<ReclaimGrantEscrow>) -> Result<()> {
        instructions::open_call::handle_reclaim_grant_escrow(ctx)
    }

    // ───────────── PatchBond: refundable bonds on unsolicited PRs ─────────────

    pub fn create_bond_policy(ctx: Context<CreateBondPolicy>, args: BondPolicyArgs) -> Result<()> {
        instructions::bond::handle_create_bond_policy(ctx, args)
    }

    pub fn update_bond_policy(ctx: Context<UpdateBondPolicy>, args: BondPolicyArgs) -> Result<()> {
        instructions::bond::handle_update_bond_policy(ctx, args)
    }

    pub fn open_bond(ctx: Context<OpenBond>, args: OpenBondArgs) -> Result<()> {
        instructions::bond::handle_open_bond(ctx, args)
    }

    /// Opens a bond from a contributor's pre-paid deposit (e.g. an x402 payment).
    pub fn open_bond_from_deposit(ctx: Context<OpenBondFromDeposit>, args: OpenBondArgs) -> Result<()> {
        instructions::bond::handle_open_bond_from_deposit(ctx, args)
    }

    /// Returns a deposit to the contributor who made it. Anyone may call it.
    pub fn reclaim_deposit(ctx: Context<ReclaimDeposit>, pr_number: u64) -> Result<()> {
        instructions::bond::handle_reclaim_deposit(ctx, pr_number)
    }

    pub fn record_verdict(
        ctx: Context<RecordVerdict>,
        verdict: Verdict,
        verdict_hash: [u8; 32],
        verdict_uri: String,
    ) -> Result<()> {
        instructions::bond::handle_record_verdict(ctx, verdict, verdict_hash, verdict_uri)
    }

    pub fn dispute_verdict(ctx: Context<DisputeVerdict>) -> Result<()> {
        instructions::bond::handle_dispute_verdict(ctx)
    }

    pub fn refund_bond(ctx: Context<SettleBond>, note: String) -> Result<()> {
        instructions::bond::handle_refund_bond(ctx, note)
    }

    pub fn forfeit_bond(ctx: Context<SettleBond>, reason: String) -> Result<()> {
        instructions::bond::handle_forfeit_bond(ctx, reason)
    }
}
