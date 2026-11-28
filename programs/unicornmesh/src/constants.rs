use anchor_lang::prelude::*;

#[constant]
pub const GRANT_SEED: &[u8] = b"grant";
#[constant]
pub const VAULT_SEED: &[u8] = b"vault";
#[constant]
pub const MILESTONE_SEED: &[u8] = b"milestone";
#[constant]
pub const DISTRIBUTION_SEED: &[u8] = b"distribution";
#[constant]
pub const RECORD_SEED: &[u8] = b"record";
#[constant]
pub const PROJECT_SEED: &[u8] = b"project";
#[constant]
pub const APPLICATION_SEED: &[u8] = b"application";
/// Owner of a grant's funding escrow (e.g. x402 payments to the grant).
#[constant]
pub const GRANT_ESCROW_SEED: &[u8] = b"grant_escrow";

/// 10,000 basis points = 100%.
pub const BPS_DENOMINATOR: u64 = 10_000;
/// Upper bound on recipients per milestone. Keeps the release transaction
/// inside Solana's account-count and compute limits.
pub const MAX_RECIPIENTS: usize = 8;
pub const MAX_MILESTONES: u16 = 16;

/// Default review window when the funder doesn't set one: 7 days.
pub const DEFAULT_REVIEW_WINDOW_SECS: i64 = 7 * 24 * 60 * 60;
/// Upper bound on the review window: 90 days. A short window only helps the
/// project, so there is no lower bound beyond > 0.
pub const MAX_REVIEW_WINDOW_SECS: i64 = 90 * 24 * 60 * 60;

pub const MAX_NAME_LEN: usize = 64;
pub const MAX_LABEL_LEN: usize = 32;
pub const MAX_URL_LEN: usize = 128;
pub const MAX_URI_LEN: usize = 200;
pub const MAX_DESCRIPTION_LEN: usize = 280;
pub const MAX_LICENSE_LEN: usize = 24;
pub const MAX_NOTE_LEN: usize = 140;

// ───────────────────────── PatchBond ─────────────────────────
#[constant]
pub const BOND_POLICY_SEED: &[u8] = b"bond_policy";
#[constant]
pub const BOND_VAULT_SEED: &[u8] = b"bond_vault";
#[constant]
pub const BOND_SEED: &[u8] = b"bond";
#[constant]
pub const CONTRIBUTOR_SEED: &[u8] = b"contributor";
/// Owner of a contributor's pre-paid (e.g. x402) bond deposit for one PR.
#[constant]
pub const DEPOSIT_SEED: &[u8] = b"deposit";

/// Default time the maintainer has to decide on a bond: 7 days. After it,
/// anyone can refund the bond. Money is never stuck with an absent maintainer.
pub const DEFAULT_BOND_WINDOW_SECS: i64 = 7 * 24 * 60 * 60;
pub const MAX_BOND_WINDOW_SECS: i64 = 30 * 24 * 60 * 60;
/// Each surge or penalty factor is capped at +100% per unit.
pub const MAX_SURGE_BPS: u16 = 10_000;
/// Reputation can lower the price by at most 90%; a bond never becomes free.
pub const MAX_REPUTATION_DISCOUNT_BPS: u16 = 9_000;
