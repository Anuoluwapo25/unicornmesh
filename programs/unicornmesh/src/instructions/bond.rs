//! PatchBond: refundable bonds on unsolicited pull requests.
//!
//! Who can move money:
//! - Refund (back to the contributor): the maintainer at any time; anyone
//!   once the checker posts a Pass verdict; anyone after the deadline.
//! - Forfeit (to the policy's forfeit recipient): the maintainer only, before
//!   the deadline, only on a Slop or Unsure verdict, with a written reason,
//!   and never on a disputed verdict the checker has not re-run.
//!
//! The checker (an AI reviewer run off-chain) can never forfeit a bond.
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use super::check_len;
use crate::{constants::*, error::UnicornMeshError, state::*};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct BondPolicyArgs {
    pub checker: Pubkey,
    pub forfeit_recipient: Pubkey,
    pub pricing: BondPricing,
    /// `None` means 7 days.
    pub decision_window_secs: Option<i64>,
    pub active: bool,
}

fn apply_policy_args(p: &mut BondPolicy, args: BondPolicyArgs, now: i64) -> Result<()> {
    require!(args.pricing.is_valid(), UnicornMeshError::InvalidBondPricing);
    require_keys_neq!(args.checker, Pubkey::default(), UnicornMeshError::Unauthorized);
    require_keys_neq!(args.forfeit_recipient, Pubkey::default(), UnicornMeshError::Unauthorized);
    let window = args.decision_window_secs.unwrap_or(DEFAULT_BOND_WINDOW_SECS);
    require!(
        window > 0 && window <= MAX_BOND_WINDOW_SECS,
        UnicornMeshError::InvalidBondWindow
    );
    p.checker = args.checker;
    p.forfeit_recipient = args.forfeit_recipient;
    p.pricing = args.pricing;
    p.decision_window_secs = window;
    p.active = args.active;
    p.updated_at = now;
    Ok(())
}

// ───────────────────────── Policy ─────────────────────────

#[derive(Accounts)]
pub struct CreateBondPolicy<'info> {
    #[account(mut)]
    pub maintainer: Signer<'info>,
    #[account(
        seeds = [PROJECT_SEED, maintainer.key().as_ref()],
        bump = project.bump,
        constraint = project.owner == maintainer.key() @ UnicornMeshError::Unauthorized
    )]
    pub project: Box<Account<'info, ProjectProfile>>,
    #[account(
        init,
        payer = maintainer,
        space = 8 + BondPolicy::INIT_SPACE,
        seeds = [BOND_POLICY_SEED, project.key().as_ref()],
        bump
    )]
    pub policy: Box<Account<'info, BondPolicy>>,
    #[account(
        mint::token_program = token_program,
        constraint = mint.decimals == 6 @ UnicornMeshError::InvalidMint
    )]
    pub mint: Box<Account<'info, Mint>>,
    #[account(
        init,
        payer = maintainer,
        seeds = [BOND_VAULT_SEED, policy.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = policy,
        token::token_program = token_program
    )]
    pub vault: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_create_bond_policy(ctx: Context<CreateBondPolicy>, args: BondPolicyArgs) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let p = &mut ctx.accounts.policy;
    p.project = ctx.accounts.project.key();
    p.maintainer = ctx.accounts.maintainer.key();
    p.mint = ctx.accounts.mint.key();
    p.vault = ctx.accounts.vault.key();
    p.created_at = now;
    p.bump = ctx.bumps.policy;
    p.vault_bump = ctx.bumps.vault;
    apply_policy_args(p, args, now)
}

#[derive(Accounts)]
pub struct UpdateBondPolicy<'info> {
    pub maintainer: Signer<'info>,
    #[account(mut, has_one = maintainer @ UnicornMeshError::Unauthorized)]
    pub policy: Box<Account<'info, BondPolicy>>,
}

/// Changes apply to bonds opened afterwards. Each open bond keeps the amount,
/// deadline and forfeit recipient it was opened with.
pub fn handle_update_bond_policy(ctx: Context<UpdateBondPolicy>, args: BondPolicyArgs) -> Result<()> {
    apply_policy_args(&mut ctx.accounts.policy, args, Clock::get()?.unix_timestamp)
}

// ───────────────────────── Open ─────────────────────────

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct OpenBondArgs {
    pub pr_number: u64,
    pub pr_url: String,
    pub head_sha: [u8; 20],
    /// Highest price the contributor accepts. Protects against the price
    /// rising between the quote and the transaction landing.
    pub max_price: u64,
}

#[derive(Accounts)]
#[instruction(args: OpenBondArgs)]
pub struct OpenBond<'info> {
    /// Pays rent. Can be the bot, so the contributor needs no SOL.
    #[account(mut)]
    pub payer: Signer<'info>,
    pub contributor: Signer<'info>,
    /// Vouches that `contributor` is the PR's author on GitHub.
    pub checker: Signer<'info>,
    #[account(
        mut,
        has_one = checker @ UnicornMeshError::Unauthorized,
        has_one = mint @ UnicornMeshError::InvalidMint,
        has_one = vault @ UnicornMeshError::InvalidTokenAccount
    )]
    pub policy: Box<Account<'info, BondPolicy>>,
    pub mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(
        mut,
        constraint = contributor_token.mint == policy.mint @ UnicornMeshError::InvalidMint,
        constraint = contributor_token.owner == contributor.key() @ UnicornMeshError::InvalidTokenAccount
    )]
    pub contributor_token: Box<Account<'info, TokenAccount>>,
    #[account(
        init_if_needed,
        payer = payer,
        space = 8 + ContributorRecord::INIT_SPACE,
        seeds = [CONTRIBUTOR_SEED, contributor.key().as_ref()],
        bump
    )]
    pub contributor_record: Box<Account<'info, ContributorRecord>>,
    /// One bond per PR: a second `open_bond` for the same PR fails here.
    #[account(
        init,
        payer = payer,
        space = 8 + Bond::INIT_SPACE,
        seeds = [BOND_SEED, policy.key().as_ref(), &args.pr_number.to_le_bytes()],
        bump
    )]
    pub bond: Box<Account<'info, Bond>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Shared bookkeeping for a new bond: prices it, updates the policy and the
/// contributor's record, and fills in the bond. Returns the price to collect.
#[allow(clippy::too_many_arguments)]
fn register_open(
    policy: &mut BondPolicy,
    policy_key: Pubkey,
    record: &mut ContributorRecord,
    record_bump: u8,
    b: &mut Bond,
    bond_bump: u8,
    contributor: Pubkey,
    args: OpenBondArgs,
    now: i64,
) -> Result<u64> {
    check_len(&args.pr_url, MAX_URL_LEN)?;
    require!(policy.active, UnicornMeshError::BondPolicyPaused);
    if record.wallet == Pubkey::default() {
        record.wallet = contributor;
        record.first_bond_at = now;
        record.bump = record_bump;
    }

    let price = policy.pricing.quote(policy.open_bonds, record);
    require!(price <= args.max_price, UnicornMeshError::BondPriceAboveLimit);

    let overflow = || error!(UnicornMeshError::MathOverflow);
    policy.open_bonds = policy.open_bonds.checked_add(1).ok_or_else(overflow)?;
    policy.open_amount = policy.open_amount.checked_add(price).ok_or_else(overflow)?;
    policy.bond_count = policy.bond_count.checked_add(1).ok_or_else(overflow)?;
    policy.total_bonded = policy.total_bonded.checked_add(price).ok_or_else(overflow)?;
    record.open_bonds = record.open_bonds.checked_add(1).ok_or_else(overflow)?;
    record.bonds_opened = record.bonds_opened.checked_add(1).ok_or_else(overflow)?;
    record.total_bonded = record.total_bonded.checked_add(price).ok_or_else(overflow)?;
    record.last_bond_at = now;

    b.policy = policy_key;
    b.contributor = contributor;
    b.pr_number = args.pr_number;
    b.pr_url = args.pr_url;
    b.head_sha = args.head_sha;
    b.amount = price;
    b.forfeit_recipient = policy.forfeit_recipient;
    b.status = BondStatus::Open;
    b.verdict = Verdict::None;
    b.opened_at = now;
    b.decision_deadline = now.checked_add(policy.decision_window_secs).ok_or_else(overflow)?;
    b.bump = bond_bump;
    Ok(price)
}

pub fn handle_open_bond(ctx: Context<OpenBond>, args: OpenBondArgs) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let policy_key = ctx.accounts.policy.key();
    let price = register_open(
        &mut ctx.accounts.policy,
        policy_key,
        &mut ctx.accounts.contributor_record,
        ctx.bumps.contributor_record,
        &mut ctx.accounts.bond,
        ctx.bumps.bond,
        ctx.accounts.contributor.key(),
        args,
        now,
    )?;
    token::transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.contributor_token.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
                authority: ctx.accounts.contributor.to_account_info(),
            },
        ),
        price,
        ctx.accounts.mint.decimals,
    )
}

// ───────────────────────── Deposits (x402) ─────────────────────────
//
// A contributor (often an AI agent) can pay a bond with a plain USDC
// transfer, e.g. an x402 payment, instead of signing `open_bond`. They pay
// into a deposit account owned by a PDA derived from
// (policy, PR number, contributor wallet). The program lets that money go
// only two places: into that contributor's bond for that PR, or back to that
// contributor. Nobody else, the bot included, can redirect it.

#[derive(Accounts)]
#[instruction(args: OpenBondArgs)]
pub struct OpenBondFromDeposit<'info> {
    /// Pays rent and vouches that `contributor` authored the PR. It can only
    /// open the bond the deposit was made for; the contributor is bound by seeds.
    #[account(mut)]
    pub checker: Signer<'info>,
    /// CHECK: the contributor's wallet. Bound to the deposit by its PDA seeds;
    /// it receives any surplus and owns the bond's refund.
    pub contributor: UncheckedAccount<'info>,
    #[account(
        mut,
        has_one = checker @ UnicornMeshError::Unauthorized,
        has_one = mint @ UnicornMeshError::InvalidMint,
        has_one = vault @ UnicornMeshError::InvalidTokenAccount
    )]
    pub policy: Box<Account<'info, BondPolicy>>,
    pub mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub vault: Box<Account<'info, TokenAccount>>,
    /// CHECK: PDA that owns the deposit token account. Holds no data.
    #[account(
        seeds = [DEPOSIT_SEED, policy.key().as_ref(), &args.pr_number.to_le_bytes(), contributor.key().as_ref()],
        bump
    )]
    pub deposit_authority: UncheckedAccount<'info>,
    #[account(
        mut,
        constraint = deposit.mint == policy.mint @ UnicornMeshError::InvalidMint,
        constraint = deposit.owner == deposit_authority.key() @ UnicornMeshError::InvalidTokenAccount
    )]
    pub deposit: Box<Account<'info, TokenAccount>>,
    #[account(
        mut,
        constraint = contributor_token.mint == policy.mint @ UnicornMeshError::InvalidMint,
        constraint = contributor_token.owner == contributor.key() @ UnicornMeshError::InvalidTokenAccount
    )]
    pub contributor_token: Box<Account<'info, TokenAccount>>,
    #[account(
        init_if_needed,
        payer = checker,
        space = 8 + ContributorRecord::INIT_SPACE,
        seeds = [CONTRIBUTOR_SEED, contributor.key().as_ref()],
        bump
    )]
    pub contributor_record: Box<Account<'info, ContributorRecord>>,
    #[account(
        init,
        payer = checker,
        space = 8 + Bond::INIT_SPACE,
        seeds = [BOND_SEED, policy.key().as_ref(), &args.pr_number.to_le_bytes()],
        bump
    )]
    pub bond: Box<Account<'info, Bond>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_open_bond_from_deposit(ctx: Context<OpenBondFromDeposit>, args: OpenBondArgs) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let pr = args.pr_number.to_le_bytes();
    let policy_key = ctx.accounts.policy.key();
    let contributor = ctx.accounts.contributor.key();
    let price = register_open(
        &mut ctx.accounts.policy,
        policy_key,
        &mut ctx.accounts.contributor_record,
        ctx.bumps.contributor_record,
        &mut ctx.accounts.bond,
        ctx.bumps.bond,
        contributor,
        args,
        now,
    )?;
    let available = ctx.accounts.deposit.amount;
    require!(available >= price, UnicornMeshError::DepositTooSmall);

    let bump = [ctx.bumps.deposit_authority];
    let seeds: &[&[u8]] = &[DEPOSIT_SEED, policy_key.as_ref(), &pr, contributor.as_ref(), &bump];
    let a = &ctx.accounts;
    let (program, decimals) = (a.token_program.key(), a.mint.decimals);
    let (from, mint, auth) = (a.deposit.to_account_info(), a.mint.to_account_info(), a.deposit_authority.to_account_info());
    pda_transfer(program, from.clone(), mint.clone(), a.vault.to_account_info(), auth.clone(), seeds, price, decimals)?;
    // Anything paid above the price goes straight back to the contributor.
    let surplus = available - price;
    if surplus > 0 {
        pda_transfer(program, from, mint, a.contributor_token.to_account_info(), auth, seeds, surplus, decimals)?;
    }
    Ok(())
}

#[derive(Accounts)]
#[instruction(pr_number: u64)]
pub struct ReclaimDeposit<'info> {
    pub caller: Signer<'info>,
    /// CHECK: the contributor's wallet; the deposit's PDA seeds bind it.
    pub contributor: UncheckedAccount<'info>,
    pub policy: Box<Account<'info, BondPolicy>>,
    #[account(address = policy.mint @ UnicornMeshError::InvalidMint)]
    pub mint: Box<Account<'info, Mint>>,
    /// CHECK: PDA that owns the deposit token account. Holds no data.
    #[account(
        seeds = [DEPOSIT_SEED, policy.key().as_ref(), &pr_number.to_le_bytes(), contributor.key().as_ref()],
        bump
    )]
    pub deposit_authority: UncheckedAccount<'info>,
    #[account(
        mut,
        constraint = deposit.mint == policy.mint @ UnicornMeshError::InvalidMint,
        constraint = deposit.owner == deposit_authority.key() @ UnicornMeshError::InvalidTokenAccount
    )]
    pub deposit: Box<Account<'info, TokenAccount>>,
    #[account(
        mut,
        constraint = contributor_token.mint == policy.mint @ UnicornMeshError::InvalidMint,
        constraint = contributor_token.owner == contributor.key() @ UnicornMeshError::InvalidTokenAccount
    )]
    pub contributor_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[allow(clippy::too_many_arguments)]
fn pda_transfer<'a>(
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

/// Sends a deposit back to the contributor who made it. Anyone may call it:
/// the money can only go to that contributor, so there is nothing to abuse.
pub fn handle_reclaim_deposit(ctx: Context<ReclaimDeposit>, pr_number: u64) -> Result<()> {
    let amount = ctx.accounts.deposit.amount;
    require!(amount > 0, UnicornMeshError::NothingToWithdraw);
    let policy_key = ctx.accounts.policy.key();
    let contributor = ctx.accounts.contributor.key();
    let pr = pr_number.to_le_bytes();
    let bump = [ctx.bumps.deposit_authority];
    let seeds: &[&[u8]] = &[DEPOSIT_SEED, policy_key.as_ref(), &pr, contributor.as_ref(), &bump];
    token::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.deposit.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.contributor_token.to_account_info(),
                authority: ctx.accounts.deposit_authority.to_account_info(),
            },
            &[seeds],
        ),
        amount,
        ctx.accounts.mint.decimals,
    )
}

// ───────────────────────── Verdict & dispute ─────────────────────────

#[derive(Accounts)]
pub struct RecordVerdict<'info> {
    pub checker: Signer<'info>,
    #[account(has_one = checker @ UnicornMeshError::Unauthorized)]
    pub policy: Box<Account<'info, BondPolicy>>,
    #[account(mut, has_one = policy @ UnicornMeshError::Unauthorized)]
    pub bond: Box<Account<'info, Bond>>,
}

/// The checker posts (or re-posts, e.g. after new commits or a dispute) its
/// signed verdict. Recording a verdict moves no money.
pub fn handle_record_verdict(
    ctx: Context<RecordVerdict>,
    verdict: Verdict,
    verdict_hash: [u8; 32],
    verdict_uri: String,
) -> Result<()> {
    check_len(&verdict_uri, MAX_URI_LEN)?;
    require!(verdict != Verdict::None, UnicornMeshError::InvalidVerdict);
    let b = &mut ctx.accounts.bond;
    require!(b.status == BondStatus::Open, UnicornMeshError::BondNotOpen);
    b.verdict = verdict;
    b.verdict_hash = verdict_hash;
    b.verdict_uri = verdict_uri;
    b.verdict_count = b.verdict_count.checked_add(1).ok_or(UnicornMeshError::MathOverflow)?;
    b.verdict_at = Clock::get()?.unix_timestamp;
    Ok(())
}

#[derive(Accounts)]
pub struct DisputeVerdict<'info> {
    pub contributor: Signer<'info>,
    #[account(mut, has_one = contributor @ UnicornMeshError::Unauthorized)]
    pub bond: Box<Account<'info, Bond>>,
    #[account(address = bond.policy @ UnicornMeshError::Unauthorized)]
    pub policy: Box<Account<'info, BondPolicy>>,
}

/// The contributor disputes a Slop or Unsure verdict, once. Forfeit is then
/// blocked until the checker posts a fresh verdict (a second-opinion run).
/// The deadline is extended by one decision window so the re-run has time;
/// if nobody acts, the bond still refunds after it.
pub fn handle_dispute_verdict(ctx: Context<DisputeVerdict>) -> Result<()> {
    let window = ctx.accounts.policy.decision_window_secs;
    let b = &mut ctx.accounts.bond;
    require!(b.status == BondStatus::Open, UnicornMeshError::BondNotOpen);
    require!(!b.disputed, UnicornMeshError::AlreadyDisputed);
    require!(
        matches!(b.verdict, Verdict::Slop | Verdict::Unsure),
        UnicornMeshError::NothingToDispute
    );
    let now = Clock::get()?.unix_timestamp;
    require!(now < b.decision_deadline, UnicornMeshError::DecisionWindowClosed);
    b.disputed = true;
    b.disputed_at = now;
    b.verdict_count_at_dispute = b.verdict_count;
    b.decision_deadline = b
        .decision_deadline
        .checked_add(window)
        .ok_or(UnicornMeshError::MathOverflow)?;
    Ok(())
}

// ───────────────────────── Settle ─────────────────────────

#[derive(Accounts)]
pub struct SettleBond<'info> {
    pub caller: Signer<'info>,
    #[account(
        mut,
        has_one = mint @ UnicornMeshError::InvalidMint,
        has_one = vault @ UnicornMeshError::InvalidTokenAccount
    )]
    pub policy: Box<Account<'info, BondPolicy>>,
    #[account(mut, has_one = policy @ UnicornMeshError::Unauthorized)]
    pub bond: Box<Account<'info, Bond>>,
    #[account(
        mut,
        seeds = [CONTRIBUTOR_SEED, bond.contributor.as_ref()],
        bump = contributor_record.bump
    )]
    pub contributor_record: Box<Account<'info, ContributorRecord>>,
    pub mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub vault: Box<Account<'info, TokenAccount>>,
    /// Refund: the contributor's token account. Forfeit: the forfeit
    /// recipient's. Checked in each handler.
    #[account(mut, constraint = destination.mint == policy.mint @ UnicornMeshError::InvalidMint)]
    pub destination: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

fn close_bond(ctx: &mut Context<SettleBond>, status: BondStatus, note: String, now: i64) -> Result<u64> {
    let overflow = || error!(UnicornMeshError::MathOverflow);
    let caller = ctx.accounts.caller.key();
    let p = &mut ctx.accounts.policy;
    let r = &mut ctx.accounts.contributor_record;
    let b = &mut ctx.accounts.bond;
    let amount = b.amount;

    p.open_bonds = p.open_bonds.checked_sub(1).ok_or_else(overflow)?;
    p.open_amount = p.open_amount.checked_sub(amount).ok_or_else(overflow)?;
    r.open_bonds = r.open_bonds.checked_sub(1).ok_or_else(overflow)?;
    match status {
        BondStatus::Refunded => {
            p.refunded_count = p.refunded_count.checked_add(1).ok_or_else(overflow)?;
            p.total_refunded = p.total_refunded.checked_add(amount).ok_or_else(overflow)?;
            r.refunded = r.refunded.checked_add(1).ok_or_else(overflow)?;
            r.total_refunded = r.total_refunded.checked_add(amount).ok_or_else(overflow)?;
        }
        BondStatus::Forfeited => {
            p.forfeited_count = p.forfeited_count.checked_add(1).ok_or_else(overflow)?;
            p.total_forfeited = p.total_forfeited.checked_add(amount).ok_or_else(overflow)?;
            r.forfeited = r.forfeited.checked_add(1).ok_or_else(overflow)?;
            r.total_forfeited = r.total_forfeited.checked_add(amount).ok_or_else(overflow)?;
        }
        BondStatus::Open => return err!(UnicornMeshError::BondNotOpen),
    }
    b.status = status;
    b.decision_note = note;
    b.closed_at = now;
    b.closed_by = caller;

    let project = p.project;
    let bump = [p.bump];
    let seeds: &[&[u8]] = &[BOND_POLICY_SEED, project.as_ref(), &bump];
    token::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.vault.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.destination.to_account_info(),
                authority: ctx.accounts.policy.to_account_info(),
            },
            &[seeds],
        ),
        amount,
        ctx.accounts.mint.decimals,
    )?;
    Ok(amount)
}

/// Returns the bond to the contributor. Allowed for the maintainer at any
/// time (merge, waive), for anyone once the checker says Pass, and for anyone
/// after the decision deadline.
pub fn handle_refund_bond(mut ctx: Context<SettleBond>, note: String) -> Result<()> {
    check_len(&note, MAX_NOTE_LEN)?;
    let now = Clock::get()?.unix_timestamp;
    let b = &ctx.accounts.bond;
    require!(b.status == BondStatus::Open, UnicornMeshError::BondNotOpen);
    require_keys_eq!(
        ctx.accounts.destination.owner,
        b.contributor,
        UnicornMeshError::InvalidTokenAccount
    );
    let is_maintainer = ctx.accounts.caller.key() == ctx.accounts.policy.maintainer;
    require!(
        is_maintainer || b.verdict == Verdict::Pass || now >= b.decision_deadline,
        UnicornMeshError::RefundNotAllowedYet
    );
    // Only the maintainer's note is stored; others cannot write to the record.
    let note = if is_maintainer { note } else { String::new() };
    close_bond(&mut ctx, BondStatus::Refunded, note, now).map(|_| ())
}

/// Sends the bond to the policy's forfeit recipient. Maintainer only, before
/// the deadline, on a Slop or Unsure verdict, with a reason. A disputed
/// verdict must be re-run by the checker first.
pub fn handle_forfeit_bond(mut ctx: Context<SettleBond>, reason: String) -> Result<()> {
    check_len(&reason, MAX_NOTE_LEN)?;
    require!(!reason.trim().is_empty(), UnicornMeshError::ReasonRequired);
    require_keys_eq!(
        ctx.accounts.caller.key(),
        ctx.accounts.policy.maintainer,
        UnicornMeshError::Unauthorized
    );
    let now = Clock::get()?.unix_timestamp;
    let b = &ctx.accounts.bond;
    require!(b.status == BondStatus::Open, UnicornMeshError::BondNotOpen);
    require!(now < b.decision_deadline, UnicornMeshError::DecisionWindowClosed);
    require!(
        matches!(b.verdict, Verdict::Slop | Verdict::Unsure),
        UnicornMeshError::ForfeitNeedsVerdict
    );
    require!(
        !b.disputed || b.verdict_count > b.verdict_count_at_dispute,
        UnicornMeshError::FreshVerdictRequired
    );
    require_keys_eq!(
        ctx.accounts.destination.owner,
        b.forfeit_recipient,
        UnicornMeshError::InvalidTokenAccount
    );
    close_bond(&mut ctx, BondStatus::Forfeited, reason, now).map(|_| ())
}
