use anchor_lang::prelude::*;

use super::check_len;
use crate::{constants::*, error::UnicornMeshError, state::*};

#[derive(Accounts)]
pub struct SubmitMilestone<'info> {
    pub project: Signer<'info>,
    #[account(mut, has_one = project @ UnicornMeshError::Unauthorized)]
    pub grant: Box<Account<'info, Grant>>,
    #[account(mut, has_one = grant @ UnicornMeshError::InvalidMilestoneIndex)]
    pub milestone: Box<Account<'info, Milestone>>,
}

pub fn handle_submit_milestone(
    ctx: Context<SubmitMilestone>,
    evidence_uri: String,
    evidence_note: String,
    evidence_hash: [u8; 32],
) -> Result<()> {
    check_len(&evidence_uri, MAX_URI_LEN)?;
    check_len(&evidence_note, MAX_DESCRIPTION_LEN)?;
    require!(
        ctx.accounts.grant.status == GrantStatus::Active,
        UnicornMeshError::GrantNotActive
    );
    let m = &mut ctx.accounts.milestone;
    require!(
        matches!(m.status, MilestoneStatus::Pending | MilestoneStatus::ChangesRequested),
        UnicornMeshError::InvalidMilestoneState
    );
    m.status = MilestoneStatus::Submitted;
    m.evidence_uri = evidence_uri;
    m.evidence_note = evidence_note;
    m.evidence_hash = evidence_hash;
    m.submission_count = m.submission_count.checked_add(1).ok_or(UnicornMeshError::MathOverflow)?;
    m.submitted_at = Clock::get()?.unix_timestamp;
    let g = &mut ctx.accounts.grant;
    g.submitted_count = g.submitted_count.checked_add(1).ok_or(UnicornMeshError::MathOverflow)?;
    Ok(())
}
