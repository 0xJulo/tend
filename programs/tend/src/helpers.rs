use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::get_associated_token_address,
    token::TokenAccount,
    token_2022::{self, MintTo},
};

use crate::{
    constants::{ASSET_SEED, VAULT_SEED},
    error::TendError,
    math::{asset_value_ceil, asset_value_floor},
    state::{ApprovedAsset, Config, MockPrice, Vault},
};

/// Verified metadata, live price, and balances for one vault asset.
#[derive(Clone, Copy, Debug)]
pub struct ValidatedAsset {
    pub mint: Pubkey,
    pub decimals: u8,
    pub price: u64,
    pub vault_balance: u64,
    pub reserve_balance: u64,
}

/// Verifies `approved_asset`, `price_feed` (matching & non-zero), and `vault_ata` for one vault asset.
pub fn validate_asset_and_vault_ata<'info>(
    mint: Pubkey,
    vault_key: Pubkey,
    approved_asset_info: &'info AccountInfo<'info>,
    price_feed_info: &'info AccountInfo<'info>,
    vault_ata_info: &'info AccountInfo<'info>,
) -> Result<ValidatedAsset> {
    let approved_asset = Account::<ApprovedAsset>::try_from(approved_asset_info)
        .map_err(|_| error!(TendError::InvalidAssetAccount))?;
    let expected_asset_pda = Pubkey::create_program_address(
        &[ASSET_SEED, mint.as_ref(), &[approved_asset.bump]],
        &crate::ID,
    )
    .map_err(|_| error!(TendError::InvalidAssetAccount))?;
    require_keys_eq!(
        approved_asset_info.key(),
        expected_asset_pda,
        TendError::InvalidAssetAccount
    );

    require_keys_eq!(
        price_feed_info.key(),
        approved_asset.price_feed,
        TendError::InvalidPriceFeed
    );
    let price_feed = Account::<MockPrice>::try_from(price_feed_info)
        .map_err(|_| error!(TendError::InvalidPriceFeed))?;
    require!(price_feed.price > 0, TendError::ZeroPrice);

    let expected_vault_ata = get_associated_token_address(&vault_key, &mint);
    require_keys_eq!(
        vault_ata_info.key(),
        expected_vault_ata,
        TendError::InvalidAssetAccount
    );
    let vault_ata = Account::<TokenAccount>::try_from(vault_ata_info)
        .map_err(|_| error!(TendError::InvalidAssetAccount))?;

    Ok(ValidatedAsset {
        mint,
        decimals: approved_asset.decimals,
        price: price_feed.price,
        vault_balance: vault_ata.amount,
        reserve_balance: 0,
    })
}

/// Verifies `reserve_ata` matches the derived ATA for `(reserve, mint)` and returns its live balance.
pub fn validate_reserve_ata<'info>(
    mint: Pubkey,
    reserve_key: Pubkey,
    reserve_ata_info: &'info AccountInfo<'info>,
) -> Result<u64> {
    let expected_reserve_ata = get_associated_token_address(&reserve_key, &mint);
    require_keys_eq!(
        reserve_ata_info.key(),
        expected_reserve_ata,
        TendError::InvalidAssetAccount
    );
    let reserve_ata = Account::<TokenAccount>::try_from(reserve_ata_info)
        .map_err(|_| error!(TendError::InvalidAssetAccount))?;
    Ok(reserve_ata.amount)
}

/// Sums the vault's total USDC value across all assets, returning `(total_floor, total_ceil)` in `u128`.
pub fn vault_total_value(assets: &[ValidatedAsset]) -> Result<(u128, u128)> {
    let mut total_floor: u128 = 0;
    let mut total_ceil: u128 = 0;
    for asset in assets {
        let v_floor = asset_value_floor(asset.vault_balance, asset.price, asset.decimals)?;
        let v_ceil = asset_value_ceil(asset.vault_balance, asset.price, asset.decimals)?;
        total_floor = total_floor
            .checked_add(v_floor as u128)
            .ok_or(TendError::MathOverflow)?;
        total_ceil = total_ceil
            .checked_add(v_ceil as u128)
            .ok_or(TendError::MathOverflow)?;
    }
    Ok((total_floor, total_ceil))
}

/// Validates all 4 `[approved_asset, price_feed, vault_ata, reserve_ata]` groups for IX-04, IX-05, and IX-06.
pub fn parse_assets_with_reserve<'info>(
    vault: &Vault,
    vault_key: Pubkey,
    reserve_key: Pubkey,
    remaining_accounts: &'info [AccountInfo<'info>],
) -> Result<Vec<ValidatedAsset>> {
    require!(
        remaining_accounts.len() == vault.assets.len() * 4,
        TendError::InvalidAssetAccount
    );

    let mut validated = Vec::with_capacity(vault.assets.len());
    for (asset_weight, chunk) in vault.assets.iter().zip(remaining_accounts.chunks_exact(4)) {
        let mut entry = validate_asset_and_vault_ata(
            asset_weight.mint,
            vault_key,
            &chunk[0],
            &chunk[1],
            &chunk[2],
        )?;
        entry.reserve_balance = validate_reserve_ata(asset_weight.mint, reserve_key, &chunk[3])?;
        validated.push(entry);
    }
    Ok(validated)
}

/// Validates all 4 `[approved_asset, price_feed, vault_ata]` groups for IX-11 (`settle_position`).
pub fn parse_assets_vault_only<'info>(
    vault: &Vault,
    vault_key: Pubkey,
    remaining_accounts: &'info [AccountInfo<'info>],
) -> Result<Vec<ValidatedAsset>> {
    require!(
        remaining_accounts.len() == vault.assets.len() * 3,
        TendError::InvalidAssetAccount
    );

    let mut validated = Vec::with_capacity(vault.assets.len());
    for (asset_weight, chunk) in vault.assets.iter().zip(remaining_accounts.chunks_exact(3)) {
        let entry = validate_asset_and_vault_ata(
            asset_weight.mint,
            vault_key,
            &chunk[0],
            &chunk[1],
            &chunk[2],
        )?;
        validated.push(entry);
    }
    Ok(validated)
}

/// Returns `true` if `user` is the vault creator or platform treasury (exempt from performance fees, REQ-53).
pub fn is_fee_exempt(user: Pubkey, vault: &Vault, config: &Config) -> bool {
    user == vault.authority || user == config.treasury
}

/// Mints performance fee shares to `creator_shares` and `treasury_shares` (skipping either if 0).
#[allow(clippy::too_many_arguments)]
pub fn mint_perf_fee_shares<'info>(
    token_2022_program: Pubkey,
    share_mint: AccountInfo<'info>,
    vault: &Vault,
    vault_info: AccountInfo<'info>,
    creator_shares: AccountInfo<'info>,
    treasury_shares: AccountInfo<'info>,
    creator_fee_shares: u64,
    treasury_fee_shares: u64,
) -> Result<()> {
    let vault_id_bytes = vault.vault_id.to_le_bytes();
    let vault_seeds: &[&[u8]] = &[
        VAULT_SEED,
        vault.authority.as_ref(),
        &vault_id_bytes,
        &[vault.bump],
    ];
    let vault_signer = &[vault_seeds];

    if creator_fee_shares > 0 {
        token_2022::mint_to(
            CpiContext::new_with_signer(
                token_2022_program,
                MintTo {
                    mint: share_mint.clone(),
                    to: creator_shares,
                    authority: vault_info.clone(),
                },
                vault_signer,
            ),
            creator_fee_shares,
        )?;
    }

    if treasury_fee_shares > 0 {
        token_2022::mint_to(
            CpiContext::new_with_signer(
                token_2022_program,
                MintTo {
                    mint: share_mint,
                    to: treasury_shares,
                    authority: vault_info,
                },
                vault_signer,
            ),
            treasury_fee_shares,
        )?;
    }

    Ok(())
}
