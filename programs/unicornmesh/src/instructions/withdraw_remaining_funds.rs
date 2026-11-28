use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{constants::*, error::UnicornMeshError, state::*};

#[derive(Accounts)]
pub struct WithdrawRemainingFunds<'info> {
    pub authority: Signer<'info>,
    #[account(
        mut,
        has_one = authority @ UnicornMeshError::Unauthorized,
        has_one = mint @ UnicornMeshError::InvalidMint,
        has_one = vault @ UnicornMeshError::InvalidTokenAccount
    )]
    pub grant: Box<Account<'info, Grant>>,
    pub mint: Box<Account<'info, Mint>>,
    #[account(
        mut,
        constraint = funder_token.mint == grant.mint @ UnicornMeshError::InvalidMint,
        constraint = funder_token.owner == authority.key() @ UnicornMeshError::InvalidTokenAccount
    )]
    pub funder_token: Box<Account<'info, TokenAccount>>,
    #[account(mut)]
    pub vault: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Returns funds to the funder.
/// - Cancelled / Completed: everything left in the ledger.
/// - Active: only the surplus above what unpaid, non-rejected milestones are owed.
/// - Draft: nothing has been deposited.
pub fn withdrawable(g: &Grant) -> Result<u64> {
    let ledger = g.ledger_balance().ok_or(UnicornMeshError::MathOverflow)?;
    Ok(match g.status {
        GrantStatus::Cancelled | GrantStatus::Completed => ledger,
        GrantStatus::Active => {
            let owed = g.outstanding_commitment().ok_or(UnicornMeshError::MathOverflow)?;
            ledger.saturating_sub(owed)
        }
        GrantStatus::Draft => 0,
    })
}

pub fn handle_withdraw_remaining_funds(ctx: Context<WithdrawRemainingFunds>) -> Result<()> {
    let amount = withdrawable(&ctx.accounts.grant)?.min(ctx.accounts.vault.amount);
    require!(amount > 0, UnicornMeshError::NothingToWithdraw);

    let g = &mut ctx.accounts.grant;
    g.total_withdrawn = g.total_withdrawn.checked_add(amount).ok_or(UnicornMeshError::MathOverflow)?;
    let authority = g.authority;
    let grant_id = g.grant_id.to_le_bytes();
    let seeds: &[&[u8]] = &[GRANT_SEED, authority.as_ref(), &grant_id, &[g.bump]];

    token::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.vault.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.funder_token.to_account_info(),
                authority: ctx.accounts.grant.to_account_info(),
            },
            &[seeds],
        ),
        amount,
        ctx.accounts.mint.decimals,
    )
}
