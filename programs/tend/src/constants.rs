use anchor_lang::prelude::*;

// *******************
// Group 1: PDA Seeds
// *******************

/// Seeds: `[CONFIG_SEED]` — derives the single global `Config` PDA.
/// Used in: IX-01 (init), IX-10 (update), and read in IX-02, IX-03, IX-04, IX-05, IX-06, IX-07, IX-08, IX-09, IX-11.
#[constant]
pub const CONFIG_SEED: &[u8] = b"config";

/// Seeds: `[ASSET_SEED, mint]` — derives an `ApprovedAsset` PDA (one per allowlisted token mint).
/// Used in: IX-02 (init), IX-09 (deactivate), and read in IX-03, IX-04, IX-05, IX-06, IX-07, IX-11.
#[constant]
pub const ASSET_SEED: &[u8] = b"asset";

/// Seeds: `[VAULT_SEED, creator, vault_id.to_le_bytes()]` — derives a `Vault` PDA (also acts as PDA signer).
/// Used in: IX-03 (init), IX-05 (rebalance/sign), and IX-04, IX-06, IX-07, IX-11 (read/sign mint, burn, transfers).
#[constant]
pub const VAULT_SEED: &[u8] = b"vault";

/// Seeds: `[SHARES_SEED, vault]` — derives a vault's Token-2022 `share_mint` PDA (6 decimals, NonTransferable + PermanentDelegate).
/// Used in: IX-03 (init), IX-04 (mint), IX-06 & IX-07 (burn/mint fees), IX-11 (Permanent Delegate burn/mint fees).
#[constant]
pub const SHARES_SEED: &[u8] = b"shares";

/// Seeds: `[PRICE_SEED, mint]` — derives a devnet `MockPrice` PDA (one per asset mint).
/// Used in: IX-08 (init/update), IX-02 (recorded as `price_feed`), and read in IX-04, IX-05, IX-06, IX-07, IX-11.
#[constant]
pub const PRICE_SEED: &[u8] = b"price";

/// Seeds: `[POSITION_SEED, vault, user]` — derives a `UserPosition` PDA (one per investor per vault).
/// Used in: IX-04 (init/update HWM), IX-06 & IX-07 (read HWM), IX-11 (update HWM & `last_settled_epoch`).
#[constant]
pub const POSITION_SEED: &[u8] = b"position";

/// Seeds: `[RESERVE_SEED]` — derives the data-less `Reserve` PDA that owns the devnet liquidity ATAs and signs swaps.
/// Used in: IX-04 (sign asset transfers out), IX-05 (sign underweight transfers out), IX-06 (sign USDC payout out).
#[constant]
pub const RESERVE_SEED: &[u8] = b"reserve";


// *******************
// Group 2: Protocol maths, time and safety limits
// *******************

// Scaling and time

#[constant]
pub const SHARE_DECIMALS: u8 = 6;

#[constant]
pub const PRICE_SCALE: u64 = 1_000_000;

#[constant]
pub const EPOCH_SECONDS: i64 = 604_800;

// Basis points and fee caps

#[constant]
pub const BPS_DENOMINATOR: u16 = 10_000;

#[constant]
pub const MAX_DEPOSIT_FEE_BPS: u16 = 1_000;

#[constant]
pub const MAX_PERFORMANCE_FEE_BPS: u16 = 5_000;

#[constant]
pub const MAX_TREASURY_PERF_SHARE_BPS: u16 = 10_000;

#[constant]
pub const REBALANCE_MAX_LOSS_BPS: u16 = 100;

// Virtual offset for ERC-4626 inflation/donation defense (H-1)

#[constant]
pub const VIRTUAL_SHARES: u64 = 1_000;

#[constant]
pub const VIRTUAL_ASSETS: u64 = 1_000;

// Maximum supported SPL asset decimals (prevents pow10 u128 overflow, M-4 / RT-02)

#[constant]
pub const MAX_ASSET_DECIMALS: u8 = 12;

// Maximum rebalance cooldown (30 days in seconds, RT-03 / L-4)

#[constant]
pub const MAX_COOLDOWN: i64 = 30 * 24 * 60 * 60;

// Asset counts

pub const CREATOR_4_ASSET_COUNT: usize = 4;

pub const MAX_ASSETS: usize = 8;