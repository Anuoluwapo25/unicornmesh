use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{error::UnicornMeshError, state::*};

#[derive(Accounts)]
pub struct DepositFunds<'info> {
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

/// The deposit rules, shared by a wallet deposit and an escrow (x402) deposit.
/// In Draft the deposit must fund exactly the configuration the funder reviewed
/// (`expected_nonce`), cover every milestone, and it activates the grant.
pub(crate) fn apply_deposit(grant: &mut Grant, amount: u64, expected_nonce: u32) -> Result<()> {
    require!(amount > 0, UnicornMeshError::ZeroAmount);
    let new_total = grant
        .total_deposited
        .checked_add(amount)
        .ok_or(UnicornMeshError::MathOverflow)?;

    match grant.status {
        GrantStatus::Draft => {
            require!(expected_nonce == grant.config_nonce, UnicornMeshError::ConfigChanged);
            require!(grant.milestone_count > 0, UnicornMeshError::DistributionMissing);
            require!(
                grant.configured_count == grant.milestone_count,
                UnicornMeshError::DistributionMissing
            );
            require!(new_total >= grant.total_allocated, UnicornMeshError::InsufficientFunds);
            grant.status = GrantStatus::Active;
            grant.activated_at = Clock::get()?.unix_timestamp;
        }
        GrantStatus::Active => {}
        _ => return err!(UnicornMeshError::GrantClosed),
    }
    grant.total_deposited = new_total;
    Ok(())
}

pub fn handle_deposit_funds(ctx: Context<DepositFunds>, amount: u64, expected_nonce: u32) -> Result<()> {
    apply_deposit(&mut ctx.accounts.grant, amount, expected_nonce)?;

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
