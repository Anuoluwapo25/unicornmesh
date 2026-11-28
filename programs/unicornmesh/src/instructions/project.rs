use anchor_lang::prelude::*;

use super::check_len;
use crate::{constants::*, state::*};

#[derive(Accounts)]
pub struct RegisterProject<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(
        init,
        payer = owner,
        space = 8 + ProjectProfile::INIT_SPACE,
        seeds = [PROJECT_SEED, owner.key().as_ref()],
        bump
    )]
    pub project: Account<'info, ProjectProfile>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateProject<'info> {
    pub owner: Signer<'info>,
    #[account(
        mut,
        seeds = [PROJECT_SEED, owner.key().as_ref()],
        bump = project.bump,
        has_one = owner
    )]
    pub project: Account<'info, ProjectProfile>,
}

fn validate(name: &str, repo_url: &str, license: &str, description: &str) -> Result<()> {
    check_len(name, MAX_NAME_LEN)?;
    check_len(repo_url, MAX_URL_LEN)?;
    check_len(license, MAX_LICENSE_LEN)?;
    check_len(description, MAX_DESCRIPTION_LEN)
}

pub fn handle_register_project(
    ctx: Context<RegisterProject>,
    name: String,
    repo_url: String,
    license: String,
    description: String,
    funding_goal: u64,
) -> Result<()> {
    validate(&name, &repo_url, &license, &description)?;
    let now = Clock::get()?.unix_timestamp;
    let p = &mut ctx.accounts.project;
    p.owner = ctx.accounts.owner.key();
    p.name = name;
    p.repo_url = repo_url;
    p.license = license;
    p.description = description;
    p.funding_goal = funding_goal;
    p.created_at = now;
    p.updated_at = now;
    p.bump = ctx.bumps.project;
    Ok(())
}

pub fn handle_update_project(
    ctx: Context<UpdateProject>,
    name: String,
    repo_url: String,
    license: String,
    description: String,
    funding_goal: u64,
) -> Result<()> {
    validate(&name, &repo_url, &license, &description)?;
    let p = &mut ctx.accounts.project;
    p.name = name;
    p.repo_url = repo_url;
    p.license = license;
    p.description = description;
    p.funding_goal = funding_goal;
    p.updated_at = Clock::get()?.unix_timestamp;
    Ok(())
}
