use anchor_lang::prelude::*;

/// Config is the global settings account for the entire platform.
/// Only one exists for the whole program, it is a PDA.
/// It is created once by the admin, and it is updated by the admin.
/// It details who the admin is for access control, the global
/// rebalance cooldown, the treasury wallet, and the three fee rates
/// that go into a config.
#[account]
#[derive(InitSpace)]
pub struct Config {
    // The admins wallet, used for admin checks
    pub admin: Pubkey,
    // Seconds between rebalances
    pub cooldown: i64,
    // The Tend treasury wallet address
    pub treasury: Pubkey,
    // Official USDC deposit mint (6 decimals) enforced on every vault
    pub usdc_mint: Pubkey,
    // Fee for deposits
    pub deposit_fee_bps: u16,
    // Performance fee on profits
    pub performance_fee_bps: u16,
    // Treasuries slice of the performance fee
    pub treasury_perf_share_bps: u16,
    // Bump saved for future calucaltations.
    pub bump: u8,
}

/// ApprovedAsset is a singular entry proving a specific token mint
/// is allowed to be used within Tend.
/// It is a PDA, and there is only one per token mint; it is created
/// by the admin of the Tend platform.
/// The admin can deactivate it (active = false) so new vaults can't add it
/// while existing vaults keep working, and it is read across the program.
#[account]
#[derive(InitSpace)]
pub struct ApprovedAsset {
    // The SPL token mint address of the asset
    // Also used in this PDA's seed
    pub mint: Pubkey,
    // The official priceed for this asset
    // Mocked on devnet for now
    pub price_feed: Pubkey,
    // Token decimals count, ususally 6 or 9
    pub decimals: u8,
    // True means it's allowed in new vaults
    pub active: bool,
    // Bump saved for future calucaltations.
    pub bump: u8,
}

/// Vault is the on-chain state for a single public Creator 4 Vault.
/// It is a PDA and there is only one per vault.
/// It also acts as the PDA signer that owns the vault's 4 token accounts,
/// as well as the mint authority and Token-2022 Permanent Delegate.
#[account]
#[derive(InitSpace)]
pub struct Vault {
    // The vaults creator wallet.
    // Only this wallet can call a rebalance.
    pub authority: Pubkey,
    // The USDC mint used for deposits and cash redemptions.
    pub deposit_mint: Pubkey,
    // The vaults Token-2022 share mint address
    pub share_mint: Pubkey,
    // The vaults assets and target weights.
    #[max_len(8)]
    pub assets: Vec<AssetWeight>,
    // Unix timestamp set to creation time and update on rebalance
    pub last_rebalance: i64,
    // Creators chosen ID used in PDA seeds
    pub vault_id: u64,
    // Bump saved for future calucaltations.
    pub bump: u8,
    // Bump saved for future calucaltations.
    pub share_mint_bump: u8,
}

/// AssetWeight pairs a single token mint with its target weight in basis points
/// (out of 10_000). It is not its own PDA account — it is stored inside Vault.assets.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub struct AssetWeight {
    // One of the vault's asset mints.
    pub mint: Pubkey,
    // The target weight
    pub weight_bps: u16,
}

/// MockPrice is a devnet stand-in for a real price oracle like Pyth so
/// vaults can be valued in USDC.
/// It is a PDA and there is one per asset mint.
#[account]
#[derive(InitSpace)]
pub struct MockPrice {
    // The asset mint that this price belongs to.
    // This also makes up one of the seeds
    pub mint: Pubkey,
    // The price in USDC with 6 decimal points.
    pub price: u64,
    // Bump saved for future calucaltations.
    pub bump: u8,
}

/// UserPosition tracks an individual's personal profit baseline in a specific vault.
/// It is a PDA and there is one per user per vault.
/// It is updated whenever the user deposits, read on cash/token redemptions,
/// and updated on Thursdays when weekly settlements are handled.
#[account]
#[derive(InitSpace)]
pub struct UserPosition {
    // The vault this position belong to.
    // Used in PDA seeds.
    pub vault: Pubkey,
    // The investors wallet address
    pub user: Pubkey,
    // The users personal baseline share price
    pub high_water_mark: u64,
    // The last Thursday week number.
    pub last_settled_epoch: u64,
    // Bump saved for future calucaltations.
    pub bump: u8,
}