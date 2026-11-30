use anchor_lang::prelude::*;

#[error_code]
pub enum TendError {
    // --- Admin & Config ---
    #[msg("Only the platform admin can perform this action")]
    NotAdmin,
    #[msg("Fee configuration exceeds allowed maximums")]
    InvalidFeeConfig,
    #[msg("Rebalance cooldown cannot be negative")]
    InvalidCooldown,

    // --- Vault Creation & Weights ---
    #[msg("Vault must contain exactly 4 assets")]
    WrongAssetCount,
    #[msg("Vault cannot contain duplicate assets")]
    DuplicateAsset,
    #[msg("Asset is not approved or has been removed")]
    AssetNotApproved,
    #[msg("Weights must all be non-zero and total 10,000 bps (100%)")]
    InvalidWeights,

    // --- Valuation, Feeds & Accounts ---
    #[msg("Price feed does not match the asset's approved price feed")]
    InvalidPriceFeed,
    #[msg("Asset price must be greater than zero")]
    ZeroPrice,
    #[msg("Reserve does not have sufficient balance to complete the swap")]
    InsufficientReserve,
    #[msg("Provided token account does not match the expected derived ATA")]
    InvalidAssetAccount,
    #[msg("Provided treasury USDC account does not match config.treasury's ATA")]
    InvalidTreasuryAccount,

    // --- Deposits & Redemptions ---
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Output is below the specified minimum slippage threshold")]
    SlippageExceeded,
    #[msg("Deposit would mint zero shares")]
    ZeroShares,
    #[msg("User does not hold enough shares for this redemption")]
    InsufficientShares,
    #[msg("UserPosition account is required for non-exempt redemptions")]
    MissingUserPosition,

    // --- Rebalance ---
    #[msg("Only the vault creator can rebalance this vault")]
    NotVaultCreator,
    #[msg("Rebalance cooldown has not elapsed yet")]
    CooldownActive,
    #[msg("Rebalance would reduce vault value by more than 1%")]
    RebalanceValueLoss,

    // --- Thursday Settlement ---
    #[msg("Vault creator and platform treasury are exempt from performance fee settlement")]
    FeeExemptAccount,
    #[msg("Position has already been settled for the current Thursday epoch")]
    EpochAlreadySettled,
    #[msg("Target user holds zero shares in this vault")]
    ZeroBalance,

    // --- General Math ---
    #[msg("Arithmetic overflow or underflow")]
    MathOverflow,
}
