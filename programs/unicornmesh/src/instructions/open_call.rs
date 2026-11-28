//! Open calls and escrow funding for grants.
//!
//! Open call: a funder creates a grant with `project = Pubkey::default()` and
//! its milestones. Projects apply; the funder selects one, which becomes the
//! grant's project. The selected project then proposes the payment split
//! (naming its dependencies) with `register_distribution`, and the funder funds it.
//!
//! Escrow funding (e.g. x402): every grant has an escrow address owned by a PDA
//! of (`GRANT_ESCROW_SEED`, grant). Money paid there can only go into that
//! grant, under the same rules as `deposit_funds`, or back to the grant's funder.
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use super::{check_len, deposit_funds::apply_deposit};
use crate::{constants::*, error::UnicornMeshError, state::*};

// ───────────────────────── Applications ─────────────────────────

#[derive(Accounts)]
pub struct ApplyToGrant<'info> {
    #[account(mut)]
    pub applicant: Signer<'info>,
    #[account(
        constraint = grant.status == GrantStatus::Draft @ UnicornMeshError::NotOpenCall,
        constraint = grant.project == Pubkey::default() @ UnicornMeshError::NotOpenCall,
        constraint = grant.authority != applicant.key() @ UnicornMeshError::Unauthorized
    )]
    pub grant: Box<Account<'info, Grant>>,
    /// One application per wallet per grant.
    #[account(
        init,
        payer = applicant,
        space = 8 + Application::INIT_SPACE,
        seeds = [APPLICATION_SEED, grant.key().as_ref(), applicant.key().as_ref()],
        bump
    )]
    pub application: Box<Account<'info, Application>>,
    pub system_program: Program<'info, System>,
}

pub fn handle_apply_to_grant(ctx: Context<ApplyToGrant>, repo_url: String, pitch: String, proposal_uri: String) -> Result<()> {
    check_len(&repo_url, MAX_URL_LEN)?;
    check_len(&pitch, MAX_DESCRIPTION_LEN)?;
    check_len(&proposal_uri, MAX_URI_LEN)?;
    let a = &mut ctx.accounts.application;
    a.grant = ctx.accounts.grant.key();
    a.applicant = ctx.accounts.applicant.key();
    a.repo_url = repo_url;
    a.pitch = pitch;
    a.proposal_uri = proposal_uri;
    a.status = ApplicationStatus::Pending;
    a.created_at = Clock::get()?.unix_timestamp;
    a.bump = ctx.bumps.application;
    Ok(())
}

#[derive(Accounts)]
pub struct SelectApplicant<'info> {
    pub authority: Signer<'info>,
    #[account(
        mut,
        has_one = authority @ UnicornMeshError::Unauthorized,
        constraint = grant.status == GrantStatus::Draft @ UnicornMeshError::NotOpenCall,
        constraint = grant.project == Pubkey::default() @ UnicornMeshError::NotOpenCall
    )]
    pub grant: Box<Account<'info, Grant>>,
    #[account(mut, has_one = grant @ UnicornMeshError::Unauthorized)]
    pub application: Box<Account<'info, Application>>,
}

/// The funder picks an applicant: it becomes the grant's project. The grant is
/// then configured as usual, and the config nonce moves so any earlier review
/// of the grant cannot be used to fund it.
pub fn handle_select_applicant(ctx: Context<SelectApplicant>) -> Result<()> {
    let a = &mut ctx.accounts.application;
    require!(a.status == ApplicationStatus::Pending, UnicornMeshError::ApplicationDecided);
    a.status = ApplicationStatus::Selected;
    let g = &mut ctx.accounts.grant;
    g.project = a.applicant;
    if g.repo_url.is_empty() {
        g.repo_url = a.repo_url.clone();
    }
    g.config_nonce = g.config_nonce.checked_add(1).ok_or(UnicornMeshError::MathOverflow)?;
    Ok(())
}

// ───────────────────────── Escrow funding (x402) ─────────────────────────

fn escrow_transfer<'a>(
    token_program: Pubkey,
    from: AccountInfo<'a>,
    mint: AccountInfo<'a>,
    to: AccountInfo<'a>,
    authority: AccountInfo<'a>,
    seeds: &[&[u8]],
    amount: u64,
    decimals: u8,
) -> Result<()> {
    token::transfer_checked(
        CpiContext::new_with_signer(token_program, TransferChecked { from, mint, to, authority }, &[seeds]),
        amount,
        decimals,
    )
}

#[derive(Accounts)]
pub struct FundFromEscrow<'info> {
    /// Anyone may move escrowed money into the grant; it can go nowhere else.
    pub caller: Signer<'info>,
    #[account(
        mut,
        has_one = mint @ UnicornMeshError::InvalidMint,
        has_one = vault @ UnicornMeshError::InvalidTokenAccount
    )]
    pub grant: Box<Account<'info, Grant>>,
    pub mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub vault: Box<Account<'info, TokenAccount>>,
    /// CHECK: PDA that owns the grant's escrow token account. Holds no data.
    #[account(seeds = [GRANT_ESCROW_SEED, grant.key().as_ref()], bump)]
    pub escrow_authority: UncheckedAccount<'info>,
    #[account(
        mut,
        constraint = escrow.mint == grant.mint @ UnicornMeshError::InvalidMint,
        constraint = escrow.owner == escrow_authority.key() @ UnicornMeshError::InvalidTokenAccount
    )]
    pub escrow: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Moves everything in the grant's escrow into the grant vault as a deposit,
/// under exactly the rules of `deposit_funds` (including `expected_nonce`).
pub fn handle_fund_from_escrow(ctx: Context<FundFromEscrow>, expected_nonce: u32) -> Result<()> {
    let amount = ctx.accounts.escrow.amount;
    apply_deposit(&mut ctx.accounts.grant, amount, expected_nonce)?;
    let grant_key = ctx.accounts.grant.key();
    let bump = [ctx.bumps.escrow_authority];
    let seeds: &[&[u8]] = &[GRANT_ESCROW_SEED, grant_key.as_ref(), &bump];
    let a = &ctx.accounts;
    escrow_transfer(
        a.token_program.key(),
        a.escrow.to_account_info(),
        a.mint.to_account_info(),
        a.vault.to_account_info(),
        a.escrow_authority.to_account_info(),
        seeds,
        amount,
        a.mint.decimals,
    )
}

#[derive(Accounts)]
pub struct ReclaimGrantEscrow<'info> {
    pub caller: Signer<'info>,
    #[account(has_one = mint @ UnicornMeshError::InvalidMint)]
    pub grant: Box<Account<'info, Grant>>,
    pub mint: Box<Account<'info, Mint>>,
    /// CHECK: PDA that owns the grant's escrow token account. Holds no data.
    #[account(seeds = [GRANT_ESCROW_SEED, grant.key().as_ref()], bump)]
    pub escrow_authority: UncheckedAccount<'info>,
    #[account(
        mut,
        constraint = escrow.mint == grant.mint @ UnicornMeshError::InvalidMint,
        constraint = escrow.owner == escrow_authority.key() @ UnicornMeshError::InvalidTokenAccount
    )]
    pub escrow: Box<Account<'info, TokenAccount>>,
    #[account(
        mut,
        constraint = funder_token.mint == grant.mint @ UnicornMeshError::InvalidMint,
        constraint = funder_token.owner == grant.authority @ UnicornMeshError::InvalidTokenAccount
    )]
    pub funder_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Returns escrowed money that never became a deposit to the grant's funder.
/// Anyone may call it; the money can only go to the funder.
pub fn handle_reclaim_grant_escrow(ctx: Context<ReclaimGrantEscrow>) -> Result<()> {
    let amount = ctx.accounts.escrow.amount;
    require!(amount > 0, UnicornMeshError::NothingToWithdraw);
    let grant_key = ctx.accounts.grant.key();
    let bump = [ctx.bumps.escrow_authority];
    let seeds: &[&[u8]] = &[GRANT_ESCROW_SEED, grant_key.as_ref(), &bump];
    let a = &ctx.accounts;
    escrow_transfer(
        a.token_program.key(),
        a.escrow.to_account_info(),
        a.mint.to_account_info(),
        a.funder_token.to_account_info(),
        a.escrow_authority.to_account_info(),
        seeds,
        amount,
        a.mint.decimals,
    )
}
