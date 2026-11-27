use anchor_lang::prelude::*;

#[error_code]
pub enum GrantMeshError {
    #[msg("Text field exceeds its maximum length")]
    TextTooLong,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Grant is not in the Draft state")]
    GrantNotDraft,
    #[msg("Grant is not Active")]
    GrantNotActive,
    #[msg("Grant is already cancelled or completed")]
    GrantClosed,
    #[msg("Distribution is locked once the grant has been funded")]
    DistributionLocked,
    #[msg("Too many milestones")]
    TooManyMilestones,
    #[msg("Milestone index does not match the next expected index")]
    InvalidMilestoneIndex,
    #[msg("Recipient list must contain between 1 and 8 entries")]
    InvalidRecipientCount,
    #[msg("Each recipient allocation must be greater than zero")]
    ZeroAllocation,
    #[msg("Allocations must sum to exactly 10,000 basis points")]
    InvalidAllocationTotal,
    #[msg("Duplicate recipient wallet")]
    DuplicateRecipient,
    #[msg("The funded project wallet must be a recipient with the Project role")]
    ProjectRecipientMissing,
    #[msg("Every milestone needs a registered distribution before funding")]
    DistributionMissing,
    #[msg("Grant configuration changed since you reviewed it")]
    ConfigChanged,
    #[msg("Deposits do not cover the total milestone allocation")]
    InsufficientFunds,
    #[msg("Token mint does not match the grant mint")]
    InvalidMint,
    #[msg("Token account is not valid for this recipient")]
    InvalidTokenAccount,
    #[msg("Milestone is not in a state that allows this action")]
    InvalidMilestoneState,
    #[msg("Signer is not authorised for this action")]
    Unauthorized,
    #[msg("Recipient accounts do not match the committed distribution")]
    RecipientMismatch,
    #[msg("Vault balance is insufficient for this release")]
    InsufficientVaultBalance,
    #[msg("An approved milestone is awaiting release")]
    ApprovedMilestonePending,
    #[msg("Arithmetic overflow")]
    MathOverflow,
    #[msg("Nothing to withdraw")]
    NothingToWithdraw,
    #[msg("A milestone is under review or awaiting resubmission")]
    MilestoneUnderReview,
    #[msg("The review window has not elapsed yet")]
    ReviewWindowOpen,
    #[msg("Review window must be between 1 second and 90 days")]
    InvalidReviewWindow,
}
