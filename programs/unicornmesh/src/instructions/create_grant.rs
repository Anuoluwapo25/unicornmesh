use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use super::check_len;
use crate::{constants::*, error::UnicornMeshError, state::*};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct CreateGrantArgs {
    pub grant_id: u64,
    pub name: String,
    pub description: String,
    pub repo_url: String,
    pub metadata_uri: String,
    /// Funded project wallet, or `Pubkey::default()` for an open call.
    pub project: Pubkey,
    /// Approval authority. `None` means the funder approves.
    pub approver: Option<Pubkey>,
    /// Seconds the approver has to review a submission before anyone can
    /// auto-approve it. `None` means 7 days.
    pub review_window_secs: Option<i64>,
}

#[derive(Accounts)]
#[instruction(args: CreateGrantArgs)]
pub struct CreateGrant<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + Grant::INIT_SPACE,
        seeds = [GRANT_SEED, authority.key().as_ref(), &args.grant_id.to_le_bytes()],
        bump
    )]
    pub grant: Box<Account<'info, Grant>>,
    /// USDC-style mint (6 decimals). Every token account the grant touches
    /// is later checked against this mint.
    #[account(
        mint::token_program = token_program,
        constraint = mint.decimals == 6 @ UnicornMeshError::InvalidMint
    )]
    pub mint: Box<Account<'info, Mint>>,
    /// PDA token account owned by the grant PDA. Only the program can move
    /// funds out of it.
    #[account(
        init,
        payer = authority,
        seeds = [VAULT_SEED, grant.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = grant,
        token::token_program = token_program
    )]
    pub vault: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_create_grant(ctx: Context<CreateGrant>, args: CreateGrantArgs) -> Result<()> {
    check_len(&args.name, MAX_NAME_LEN)?;
    check_len(&args.description, MAX_DESCRIPTION_LEN)?;
    check_len(&args.repo_url, MAX_URL_LEN)?;
    check_len(&args.metadata_uri, MAX_URI_LEN)?;
    // `Pubkey::default()` as the project makes the grant an open call: projects
    // apply and the funder selects one. Until then no payment split can be
    // registered (it must include the project), so the grant cannot be funded.
    let review_window = args.review_window_secs.unwrap_or(DEFAULT_REVIEW_WINDOW_SECS);
    require!(
        review_window > 0 && review_window <= MAX_REVIEW_WINDOW_SECS,
        UnicornMeshError::InvalidReviewWindow
    );

    let g = &mut ctx.accounts.grant;
    g.authority = ctx.accounts.authority.key();
    g.approver = args.approver.unwrap_or(g.authority);
    g.project = args.project;
    g.mint = ctx.accounts.mint.key();
    g.vault = ctx.accounts.vault.key();
    g.grant_id = args.grant_id;
    g.name = args.name;
    g.description = args.description;
    g.repo_url = args.repo_url;
    g.metadata_uri = args.metadata_uri;
    g.status = GrantStatus::Draft;
    g.review_window_secs = review_window;
    g.created_at = Clock::get()?.unix_timestamp;
    g.bump = ctx.bumps.grant;
    g.vault_bump = ctx.bumps.vault;
    Ok(())
}
