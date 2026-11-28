use anchor_lang::prelude::*;

use super::check_len;
use crate::{constants::*, error::UnicornMeshError, state::*};

#[derive(Accounts)]
pub struct RegisterDistribution<'info> {
    /// Funder or funded project. Both may propose the split while in Draft;
    /// the funder commits to the final version when depositing.
    #[account(
        mut,
        constraint = (signer.key() == grant.authority || signer.key() == grant.project)
            @ UnicornMeshError::Unauthorized
    )]
    pub signer: Signer<'info>,
    #[account(mut)]
    pub grant: Box<Account<'info, Grant>>,
    #[account(has_one = grant @ UnicornMeshError::InvalidMilestoneIndex)]
    pub milestone: Box<Account<'info, Milestone>>,
    #[account(
        init_if_needed,
        payer = signer,
        space = 8 + DistributionConfig::INIT_SPACE,
        seeds = [DISTRIBUTION_SEED, milestone.key().as_ref()],
        bump
    )]
    pub distribution: Box<Account<'info, DistributionConfig>>,
    pub system_program: Program<'info, System>,
}

pub fn validate_recipients(recipients: &[Recipient], project: &Pubkey) -> Result<()> {
    require!(
        !recipients.is_empty() && recipients.len() <= MAX_RECIPIENTS,
        UnicornMeshError::InvalidRecipientCount
    );
    let mut total: u64 = 0;
    let mut has_project = false;
    for (i, r) in recipients.iter().enumerate() {
        require!(r.bps > 0, UnicornMeshError::ZeroAllocation);
        require_keys_neq!(r.wallet, Pubkey::default(), UnicornMeshError::InvalidTokenAccount);
        check_len(&r.label, MAX_LABEL_LEN)?;
        check_len(&r.repo_url, MAX_URL_LEN)?;
        for other in &recipients[..i] {
            require_keys_neq!(other.wallet, r.wallet, UnicornMeshError::DuplicateRecipient);
        }
        if r.role == RecipientRole::Project && r.wallet == *project {
            has_project = true;
        }
        total = total.checked_add(r.bps as u64).ok_or(UnicornMeshError::MathOverflow)?;
    }
    require!(total == BPS_DENOMINATOR, UnicornMeshError::InvalidAllocationTotal);
    require!(has_project, UnicornMeshError::ProjectRecipientMissing);
    Ok(())
}

pub fn handle_register_distribution(
    ctx: Context<RegisterDistribution>,
    recipients: Vec<Recipient>,
) -> Result<()> {
    let grant = &mut ctx.accounts.grant;
    // Recipients are frozen the moment the grant is funded.
    require!(grant.status == GrantStatus::Draft, UnicornMeshError::DistributionLocked);
    validate_recipients(&recipients, &grant.project)?;

    let d = &mut ctx.accounts.distribution;
    if d.version == 0 {
        d.grant = grant.key();
        d.milestone = ctx.accounts.milestone.key();
        d.bump = ctx.bumps.distribution;
        grant.configured_count = grant.configured_count.checked_add(1).ok_or(UnicornMeshError::MathOverflow)?;
    }
    d.recipients = recipients;
    d.version = d.version.checked_add(1).ok_or(UnicornMeshError::MathOverflow)?;
    d.registered_by = ctx.accounts.signer.key();
    d.updated_at = Clock::get()?.unix_timestamp;
    grant.config_nonce = grant.config_nonce.checked_add(1).ok_or(UnicornMeshError::MathOverflow)?;
    Ok(())
}
