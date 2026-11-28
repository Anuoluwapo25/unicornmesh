use anchor_lang::prelude::*;

use super::check_len;
use crate::{constants::*, error::UnicornMeshError, state::*};

#[derive(Accounts)]
#[instruction(index: u16)]
pub struct CreateMilestone<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority @ UnicornMeshError::Unauthorized)]
    pub grant: Box<Account<'info, Grant>>,
    #[account(
        init,
        payer = authority,
        space = 8 + Milestone::INIT_SPACE,
        seeds = [MILESTONE_SEED, grant.key().as_ref(), &index.to_le_bytes()],
        bump
    )]
    pub milestone: Box<Account<'info, Milestone>>,
    pub system_program: Program<'info, System>,
}

pub fn handle_create_milestone(
    ctx: Context<CreateMilestone>,
    index: u16,
    title: String,
    description: String,
    amount: u64,
) -> Result<()> {
    check_len(&title, MAX_NAME_LEN)?;
    check_len(&description, MAX_DESCRIPTION_LEN)?;
    require!(amount > 0, UnicornMeshError::ZeroAmount);

    let grant = &mut ctx.accounts.grant;
    require!(grant.status == GrantStatus::Draft, UnicornMeshError::GrantNotDraft);
    require!(index == grant.milestone_count, UnicornMeshError::InvalidMilestoneIndex);
    require!(grant.milestone_count < MAX_MILESTONES, UnicornMeshError::TooManyMilestones);

    grant.milestone_count = grant.milestone_count.checked_add(1).ok_or(UnicornMeshError::MathOverflow)?;
    grant.total_allocated = grant
        .total_allocated
        .checked_add(amount)
        .ok_or(UnicornMeshError::MathOverflow)?;
    grant.config_nonce = grant.config_nonce.checked_add(1).ok_or(UnicornMeshError::MathOverflow)?;

    let m = &mut ctx.accounts.milestone;
    m.grant = grant.key();
    m.index = index;
    m.title = title;
    m.description = description;
    m.amount = amount;
    m.status = MilestoneStatus::Pending;
    m.approver = grant.approver;
    m.bump = ctx.bumps.milestone;
    Ok(())
}
