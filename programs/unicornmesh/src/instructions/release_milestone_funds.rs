use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{constants::*, error::UnicornMeshError, state::*};

/// Pays out an approved milestone according to its committed distribution.
///
/// Permissionless crank: once the approver has approved, anyone (usually the
/// approver in the same transaction, or the project) can execute the payout.
/// Recipients and percentages were frozen at funding time, so the caller
/// cannot influence where the money goes.
///
/// `remaining_accounts` must hold one writable token account per recipient,
/// in the order stored in the distribution config. Each is checked for
/// program ownership, mint and owner wallet.
#[derive(Accounts)]
pub struct ReleaseMilestoneFunds<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(
        mut,
        has_one = mint @ UnicornMeshError::InvalidMint,
        has_one = vault @ UnicornMeshError::InvalidTokenAccount
    )]
    pub grant: Box<Account<'info, Grant>>,
    #[account(
        mut,
        has_one = grant @ UnicornMeshError::InvalidMilestoneIndex,
        // Checked here, before the record PDA is created, so that paying a
        // paid or rejected milestone fails with a clear error.
        constraint = milestone.status == MilestoneStatus::Approved @ UnicornMeshError::InvalidMilestoneState,
        seeds = [MILESTONE_SEED, grant.key().as_ref(), &milestone.index.to_le_bytes()],
        bump = milestone.bump
    )]
    pub milestone: Box<Account<'info, Milestone>>,
    #[account(
        seeds = [DISTRIBUTION_SEED, milestone.key().as_ref()],
        bump = distribution.bump,
        has_one = grant @ UnicornMeshError::RecipientMismatch,
        has_one = milestone @ UnicornMeshError::RecipientMismatch
    )]
    pub distribution: Box<Account<'info, DistributionConfig>>,
    /// One receipt per milestone. `init_if_needed` lets the status check run
    /// first (clear error), and the handler refuses to overwrite a record that
    /// has already been written: a second, independent double-pay guard.
    #[account(
        init_if_needed,
        payer = payer,
        space = 8 + DistributionRecord::INIT_SPACE,
        seeds = [RECORD_SEED, milestone.key().as_ref()],
        bump
    )]
    pub record: Box<Account<'info, DistributionRecord>>,
    pub mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub vault: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Splits `amount` by basis points using integer maths. Any rounding dust is
/// added to the first Project-role recipient so the sum always equals `amount`.
pub fn split_amount(amount: u64, recipients: &[Recipient]) -> Result<Vec<u64>> {
    let mut out = Vec::with_capacity(recipients.len());
    let mut sum: u64 = 0;
    for r in recipients {
        let share = (amount as u128)
            .checked_mul(r.bps as u128)
            .ok_or(UnicornMeshError::MathOverflow)?
            / BPS_DENOMINATOR as u128;
        let share = u64::try_from(share).map_err(|_| UnicornMeshError::MathOverflow)?;
        sum = sum.checked_add(share).ok_or(UnicornMeshError::MathOverflow)?;
        out.push(share);
    }
    let dust = amount.checked_sub(sum).ok_or(UnicornMeshError::MathOverflow)?;
    if dust > 0 {
        let idx = recipients
            .iter()
            .position(|r| r.role == RecipientRole::Project)
            .unwrap_or(0);
        out[idx] = out[idx].checked_add(dust).ok_or(UnicornMeshError::MathOverflow)?;
    }
    Ok(out)
}

pub fn handle_release_milestone_funds<'info>(
    ctx: Context<'info, ReleaseMilestoneFunds<'info>>,
) -> Result<()> {
    let grant = &ctx.accounts.grant;
    let milestone = &ctx.accounts.milestone;
    let recipients = ctx.accounts.distribution.recipients.clone();

    require!(grant.status == GrantStatus::Active, UnicornMeshError::GrantNotActive);
    require!(
        milestone.status == MilestoneStatus::Approved,
        UnicornMeshError::InvalidMilestoneState
    );
    require!(ctx.accounts.record.total == 0, UnicornMeshError::InvalidMilestoneState);
    require!(
        ctx.remaining_accounts.len() == recipients.len(),
        UnicornMeshError::RecipientMismatch
    );

    let amount = milestone.amount;
    // Ledger check and real balance check: never pay out more than the grant holds.
    let ledger = grant.ledger_balance().ok_or(UnicornMeshError::MathOverflow)?;
    require!(ledger >= amount, UnicornMeshError::InsufficientVaultBalance);
    require!(
        ctx.accounts.vault.amount >= amount,
        UnicornMeshError::InsufficientVaultBalance
    );

    // Validate every destination before moving any money.
    for (info, r) in ctx.remaining_accounts.iter().zip(recipients.iter()) {
        require!(info.is_writable, UnicornMeshError::InvalidTokenAccount);
        require_keys_eq!(*info.owner, token::ID, UnicornMeshError::InvalidTokenAccount);
        let data = info.try_borrow_data()?;
        let ta = TokenAccount::try_deserialize(&mut &data[..])
            .map_err(|_| UnicornMeshError::InvalidTokenAccount)?;
        require_keys_eq!(ta.mint, grant.mint, UnicornMeshError::InvalidMint);
        require_keys_eq!(ta.owner, r.wallet, UnicornMeshError::RecipientMismatch);
        require_keys_neq!(info.key(), grant.vault, UnicornMeshError::InvalidTokenAccount);
    }

    let shares = split_amount(amount, &recipients)?;
    let now = Clock::get()?;

    // Effects before interactions: state is final before any CPI runs.
    let grant_key = grant.key();
    let milestone_key = milestone.key();
    let milestone_index = milestone.index;
    let authority = grant.authority;
    let grant_id = grant.grant_id.to_le_bytes();
    let bump = grant.bump;
    {
        let m = &mut ctx.accounts.milestone;
        m.status = MilestoneStatus::Paid;
        m.paid_at = now.unix_timestamp;
        let g = &mut ctx.accounts.grant;
        g.total_released = g.total_released.checked_add(amount).ok_or(UnicornMeshError::MathOverflow)?;
        g.approved_unpaid = g.approved_unpaid.checked_sub(1).ok_or(UnicornMeshError::MathOverflow)?;
        g.paid_count = g.paid_count.checked_add(1).ok_or(UnicornMeshError::MathOverflow)?;
        if g.paid_count + g.rejected_count == g.milestone_count {
            g.status = GrantStatus::Completed;
        }
        let rec = &mut ctx.accounts.record;
        rec.grant = grant_key;
        rec.milestone = milestone_key;
        rec.milestone_index = milestone_index;
        rec.recipients = recipients.iter().map(|r| r.wallet).collect();
        rec.amounts = shares.clone();
        rec.total = amount;
        rec.config_version = ctx.accounts.distribution.version;
        rec.executed_by = ctx.accounts.payer.key();
        rec.executed_at = now.unix_timestamp;
        rec.slot = now.slot;
        rec.bump = ctx.bumps.record;
    }

    let seeds: &[&[u8]] = &[GRANT_SEED, authority.as_ref(), &grant_id, &[bump]];
    let signer = &[seeds];
    let decimals = ctx.accounts.mint.decimals;
    for (info, share) in ctx.remaining_accounts.iter().zip(shares.iter()) {
        if *share == 0 {
            continue;
        }
        token::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.vault.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: info.clone(),
                    authority: ctx.accounts.grant.to_account_info(),
                },
                signer,
            ),
            *share,
            decimals,
        )?;
    }

    emit!(MilestoneReleased {
        grant: grant_key,
        milestone: milestone_key,
        milestone_index,
        total: amount,
        recipients: recipients.iter().map(|r| r.wallet).collect(),
        amounts: shares,
    });
    Ok(())
}

#[event]
pub struct MilestoneReleased {
    pub grant: Pubkey,
    pub milestone: Pubkey,
    pub milestone_index: u16,
    pub total: u64,
    pub recipients: Vec<Pubkey>,
    pub amounts: Vec<u64>,
}
