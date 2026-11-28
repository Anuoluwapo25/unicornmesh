use anchor_lang::prelude::*;

use super::check_len;
use crate::{constants::*, error::UnicornMeshError, state::*};

/// Shared accounts for approve / reject / request-changes. Only the grant's
/// approval authority may sign. The only other path to approval is
/// `auto_approve_milestone`, after the review window has elapsed.
#[derive(Accounts)]
pub struct ReviewMilestone<'info> {
    pub approver: Signer<'info>,
    #[account(mut, has_one = approver @ UnicornMeshError::Unauthorized)]
    pub grant: Box<Account<'info, Grant>>,
    #[account(mut, has_one = grant @ UnicornMeshError::InvalidMilestoneIndex)]
    pub milestone: Box<Account<'info, Milestone>>,
}

/// Permissionless: anyone may auto-approve a submission the approver has
/// left unreviewed for longer than the grant's review window.
#[derive(Accounts)]
pub struct AutoApproveMilestone<'info> {
    pub caller: Signer<'info>,
    #[account(mut)]
    pub grant: Box<Account<'info, Grant>>,
    #[account(mut, has_one = grant @ UnicornMeshError::InvalidMilestoneIndex)]
    pub milestone: Box<Account<'info, Milestone>>,
}

/// Checks the grant is Active and the milestone Submitted, then takes the
/// milestone out of the under-review count.
fn end_review(grant: &mut Grant, milestone: &Milestone) -> Result<i64> {
    require!(grant.status == GrantStatus::Active, UnicornMeshError::GrantNotActive);
    require!(
        milestone.status == MilestoneStatus::Submitted,
        UnicornMeshError::InvalidMilestoneState
    );
    grant.submitted_count = grant
        .submitted_count
        .checked_sub(1)
        .ok_or(UnicornMeshError::MathOverflow)?;
    Ok(Clock::get()?.unix_timestamp)
}

fn approve(grant: &mut Grant, m: &mut Milestone, approver: Pubkey, note: String, now: i64) -> Result<()> {
    m.status = MilestoneStatus::Approved;
    m.review_note = note;
    m.approver = approver;
    m.reviewed_at = now;
    m.approved_at = now;
    grant.approved_unpaid = grant.approved_unpaid.checked_add(1).ok_or(UnicornMeshError::MathOverflow)?;
    Ok(())
}

pub fn handle_approve_milestone(ctx: Context<ReviewMilestone>, note: String) -> Result<()> {
    check_len(&note, MAX_NOTE_LEN)?;
    let approver = ctx.accounts.approver.key();
    let g = &mut ctx.accounts.grant;
    let m = &mut ctx.accounts.milestone;
    let now = end_review(g, m)?;
    approve(g, m, approver, note, now)
}

pub fn handle_auto_approve_milestone(ctx: Context<AutoApproveMilestone>) -> Result<()> {
    let g = &mut ctx.accounts.grant;
    let m = &mut ctx.accounts.milestone;
    let deadline = m
        .submitted_at
        .checked_add(g.review_window_secs)
        .ok_or(UnicornMeshError::MathOverflow)?;
    let now = end_review(g, m)?;
    require!(now >= deadline, UnicornMeshError::ReviewWindowOpen);
    // Pubkey::default() as the approver marks the approval as automatic.
    approve(g, m, Pubkey::default(), "Auto-approved: review window elapsed".to_string(), now)
}

pub fn handle_reject_milestone(ctx: Context<ReviewMilestone>, note: String) -> Result<()> {
    check_len(&note, MAX_NOTE_LEN)?;
    let g = &mut ctx.accounts.grant;
    let m = &mut ctx.accounts.milestone;
    let now = end_review(g, m)?;
    m.status = MilestoneStatus::Rejected;
    m.review_note = note;
    m.reviewed_at = now;
    g.total_forfeited = g.total_forfeited.checked_add(m.amount).ok_or(UnicornMeshError::MathOverflow)?;
    g.rejected_count = g.rejected_count.checked_add(1).ok_or(UnicornMeshError::MathOverflow)?;
    if g.paid_count + g.rejected_count == g.milestone_count {
        g.status = GrantStatus::Completed;
    }
    Ok(())
}

pub fn handle_request_changes(ctx: Context<ReviewMilestone>, note: String) -> Result<()> {
    check_len(&note, MAX_NOTE_LEN)?;
    let g = &mut ctx.accounts.grant;
    let m = &mut ctx.accounts.milestone;
    let now = end_review(g, m)?;
    m.status = MilestoneStatus::ChangesRequested;
    m.review_note = note;
    m.reviewed_at = now;
    // The project gets one review window to resubmit before the funder may cancel.
    let deadline = now.checked_add(g.review_window_secs).ok_or(UnicornMeshError::MathOverflow)?;
    g.resubmit_deadline = g.resubmit_deadline.max(deadline);
    Ok(())
}
