use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{error::GrantMeshError, state::*};

#[derive(Accounts)]
pub struct DepositFunds<'info> {
    pub authority: Signer<'info>,
    #[account(
        mut,
        has_one = authority @ GrantMeshError::Unauthorized,
        has_one = mint @ GrantMeshError::InvalidMint,
        has_one = vault @ GrantMeshError::InvalidTokenAccount
    )]
    pub grant: Box<Account<'info, Grant>>,
    pub mint: Box<Account<'info, Mint>>,
    #[account(
        mut,
        constraint = funder_token.mint == grant.mint @ GrantMeshError::InvalidMint,
        constraint = funder_token.owner == authority.key() @ GrantMeshError::InvalidTokenAccount
    )]
    pub funder_token: Box<Account<'info, TokenAccount>>,
    #[account(mut)]
    pub vault: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_deposit_funds(ctx: Context<DepositFunds>, amount: u64, expected_nonce: u32) -> Result<()> {
    require!(amount > 0, GrantMeshError::ZeroAmount);
    let grant = &mut ctx.accounts.grant;
    let new_total = grant
        .total_deposited
        .checked_add(amount)
        .ok_or(GrantMeshError::MathOverflow)?;

    match grant.status {
        GrantStatus::Draft => {
            // The funder must be funding exactly the configuration they reviewed.
            require!(expected_nonce == grant.config_nonce, GrantMeshError::ConfigChanged);
            require!(grant.milestone_count > 0, GrantMeshError::DistributionMissing);
            require!(
                grant.configured_count == grant.milestone_count,
                GrantMeshError::DistributionMissing
            );
            require!(new_total >= grant.total_allocated, GrantMeshError::InsufficientFunds);
            grant.status = GrantStatus::Active;
            grant.activated_at = Clock::get()?.unix_timestamp;
        }
        GrantStatus::Active => {}
        _ => return err!(GrantMeshError::GrantClosed),
    }
    grant.total_deposited = new_total;

    token::transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.funder_token.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
                authority: ctx.accounts.authority.to_account_info(),
            },
        ),
        amount,
        ctx.accounts.mint.decimals,
    )
}
