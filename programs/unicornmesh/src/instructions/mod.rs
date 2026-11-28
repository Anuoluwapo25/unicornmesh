pub mod project;
pub mod create_grant;
pub mod create_milestone;
pub mod register_distribution;
pub mod deposit_funds;
pub mod submit_milestone;
pub mod review_milestone;
pub mod release_milestone_funds;
pub mod cancel_grant;
pub mod withdraw_remaining_funds;
pub mod bond;
pub mod open_call;

pub use project::*;
pub use create_grant::*;
pub use create_milestone::*;
pub use register_distribution::*;
pub use deposit_funds::*;
pub use submit_milestone::*;
pub use review_milestone::*;
pub use release_milestone_funds::*;
pub use cancel_grant::*;
pub use withdraw_remaining_funds::*;
pub use bond::*;
pub use open_call::*;

use crate::error::UnicornMeshError;
use anchor_lang::prelude::*;

pub(crate) fn check_len(s: &str, max: usize) -> Result<()> {
    require!(s.len() <= max, UnicornMeshError::TextTooLong);
    Ok(())
}
