use anchor_lang::prelude::*;

use crate::{error::UnicornMeshError, state::*};

#[derive(Accounts)]
pub struct CancelGrant<'info> {
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority @ UnicornMeshError::Unauthorized)]
    pub grant: Box<Account<'info, Grant>>,
}

/// Cancels a Draft or Active grant. Blocked while any milestone is approved
/// but unpaid, so a funder cannot approve work and then pull the money back.
/// Release is permissionless, so the project can always crank an approved
/// payout before (or after) a cancellation attempt.
///
/// Also blocked while any milestone is submitted and awaiting review, and
/// until the resubmission window after a request for changes has passed.
/// Otherwise a funder could cancel (or request changes, then cancel) to
/// reclaim money for finished work.
pub fn handle_cancel_grant(ctx: Context<CancelGrant>) -> Result<()> {
    let g = &mut ctx.accounts.grant;
    require!(
        matches!(g.status, GrantStatus::Draft | GrantStatus::Active),
        UnicornMeshError::GrantClosed
    );
    require!(g.approved_unpaid == 0, UnicornMeshError::ApprovedMilestonePending);
    require!(g.submitted_count == 0, UnicornMeshError::MilestoneUnderReview);
    require!(
        Clock::get()?.unix_timestamp >= g.resubmit_deadline,
        UnicornMeshError::MilestoneUnderReview
    );
    g.status = GrantStatus::Cancelled;
    Ok(())
}
