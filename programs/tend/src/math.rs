use anchor_lang::prelude::*;
use crate::{constants::*, error::TendError};

/// Computes `10^decimals` in `u128` for converting between whole tokens and base units.
pub fn pow10(decimals: u8) -> Result<u128> {
    10u128
        .checked_pow(decimals as u32)
        .ok_or_else(|| error!(TendError::MathOverflow))
}

/// Computes `floor(a * b / denominator)` in `u128`, rounding down against the caller.
pub fn mul_div_floor(a: u128, b: u128, denominator: u128) -> Result<u64> {
    require!(denominator > 0, TendError::MathOverflow);
    let num = a.checked_mul(b).ok_or(TendError::MathOverflow)?;
    let res = num.checked_div(denominator).ok_or(TendError::MathOverflow)?;
    u64::try_from(res).map_err(|_| error!(TendError::MathOverflow))
}

/// Computes `ceil(a * b / denominator)` in `u128`, rounding up for fees or conservative valuation.
pub fn mul_div_ceil(a: u128, b: u128, denominator: u128) -> Result<u64> {
    require!(denominator > 0, TendError::MathOverflow);
    let num = a.checked_mul(b).ok_or(TendError::MathOverflow)?;
    let bumped = num
        .checked_add(denominator - 1)
        .ok_or(TendError::MathOverflow)?;
    let res = bumped.checked_div(denominator).ok_or(TendError::MathOverflow)?;
    u64::try_from(res).map_err(|_| error!(TendError::MathOverflow))
}

/// Returns an asset's USDC value rounded down: `floor(balance * price / 10^decimals)`.
pub fn asset_value_floor(balance: u64, price: u64, decimals: u8) -> Result<u64> {
    mul_div_floor(balance as u128, price as u128, pow10(decimals)?)
}

/// Returns an asset's USDC value rounded up: `ceil(balance * price / 10^decimals)`.
pub fn asset_value_ceil(balance: u64, price: u64, decimals: u8) -> Result<u64> {
    mul_div_ceil(balance as u128, price as u128, pow10(decimals)?)
}

/// Returns the current share price in USDC base units per whole share using virtual offsets (H-1):
/// `floor((vault_value + VIRTUAL_ASSETS) * PRICE_SCALE / (total_shares + VIRTUAL_SHARES))`.
pub fn share_price(vault_value_usdc: u128, total_shares: u64) -> Result<u64> {
    let eff_value = vault_value_usdc
        .checked_add(VIRTUAL_ASSETS as u128)
        .ok_or(TendError::MathOverflow)?;
    let eff_shares = (total_shares as u128)
        .checked_add(VIRTUAL_SHARES as u128)
        .ok_or(TendError::MathOverflow)?;
    mul_div_floor(eff_value, PRICE_SCALE as u128, eff_shares)
}

/// Computes the deposit fee rounded up (`ceil`) and returns `(deposit_fee, net_deposit)`.
pub fn calc_deposit_fee(amount: u64, deposit_fee_bps: u16) -> Result<(u64, u64)> {
    let fee = mul_div_ceil(
        amount as u128,
        deposit_fee_bps as u128,
        BPS_DENOMINATOR as u128,
    )?;
    let net = amount.checked_sub(fee).ok_or(TendError::MathOverflow)?;
    Ok((fee, net))
}

/// Computes an asset's target USDC slice rounded down: `floor(total_usdc * weight_bps / 10_000)`.
pub fn weight_slice_floor(total_usdc: u128, weight_bps: u16) -> Result<u64> {
    mul_div_floor(total_usdc, weight_bps as u128, BPS_DENOMINATOR as u128)
}

/// Converts a USDC amount into asset base units rounded down: `floor(usdc_amount * 10^decimals / price)`.
pub fn tokens_for_usdc_floor(usdc_amount: u64, price: u64, decimals: u8) -> Result<u64> {
    mul_div_floor(usdc_amount as u128, pow10(decimals)?, price as u128)
}

/// Computes shares minted with ERC-4626 virtual shares/assets offsets (H-1):
/// `floor(added_value * (total_shares + VIRTUAL_SHARES) / (vault_value_before_ceil + VIRTUAL_ASSETS))`.
/// On a brand-new empty vault (`0 / 0`), this simplifies to 1:1 with `added_value`.
pub fn calc_shares_to_mint(
    _net_deposit: u64,
    added_value: u128,
    total_shares: u64,
    vault_value_before_ceil: u128,
) -> Result<u64> {
    let eff_shares = (total_shares as u128)
        .checked_add(VIRTUAL_SHARES as u128)
        .ok_or(TendError::MathOverflow)?;
    let eff_value = vault_value_before_ceil
        .checked_add(VIRTUAL_ASSETS as u128)
        .ok_or(TendError::MathOverflow)?;
    mul_div_floor(added_value, eff_shares, eff_value)
}

/// Computes the user's updated weighted-average `high_water_mark` rounded down (`floor`).
pub fn calc_updated_hwm(
    old_shares: u64,
    old_hwm: u64,
    new_shares: u64,
    entry_price: u64,
) -> Result<u64> {
    if old_shares == 0 {
        return Ok(entry_price);
    }
    let old_cost = (old_shares as u128)
        .checked_mul(old_hwm as u128)
        .ok_or(TendError::MathOverflow)?;
    let new_cost = (new_shares as u128)
        .checked_mul(entry_price as u128)
        .ok_or(TendError::MathOverflow)?;
    let total_cost = old_cost.checked_add(new_cost).ok_or(TendError::MathOverflow)?;
    let total_shares = (old_shares as u128)
        .checked_add(new_shares as u128)
        .ok_or(TendError::MathOverflow)?;
    let hwm = total_cost
        .checked_div(total_shares)
        .ok_or(TendError::MathOverflow)?;
    u64::try_from(hwm).map_err(|_| error!(TendError::MathOverflow))
}

/// Computes `(fee_shares, creator_fee_shares, treasury_fee_shares)` with zero supply drift; returns `(0, 0, 0)` when `current_price <= hwm`.
pub fn calc_performance_fee(
    target_shares: u64,
    current_price: u64,
    hwm: u64,
    performance_fee_bps: u16,
    treasury_perf_share_bps: u16,
) -> Result<(u64, u64, u64)> {
    if target_shares == 0 || performance_fee_bps == 0 || current_price <= hwm {
        return Ok((0, 0, 0));
    }
    let gain = (current_price - hwm) as u128;
    let numerator = (target_shares as u128)
        .checked_mul(gain)
        .ok_or(TendError::MathOverflow)?;
    let denominator = (current_price as u128)
        .checked_mul(BPS_DENOMINATOR as u128)
        .ok_or(TendError::MathOverflow)?;

    let fee_shares = mul_div_ceil(numerator, performance_fee_bps as u128, denominator)?;
    let treasury_fee_shares = mul_div_floor(
        fee_shares as u128,
        treasury_perf_share_bps as u128,
        BPS_DENOMINATOR as u128,
    )?;
    let creator_fee_shares = fee_shares
        .checked_sub(treasury_fee_shares)
        .ok_or(TendError::MathOverflow)?;

    Ok((fee_shares, creator_fee_shares, treasury_fee_shares))
}

/// Computes a redeemer's pro-rata token slice rounded down using virtual share offset (H-1):
/// `floor(vault_balance * net_shares / (total_shares_before + VIRTUAL_SHARES))`.
pub fn pro_rata_tokens_floor(
    vault_balance: u64,
    net_shares: u64,
    total_shares_before: u64,
) -> Result<u64> {
    let eff_shares = (total_shares_before as u128)
        .checked_add(VIRTUAL_SHARES as u128)
        .ok_or(TendError::MathOverflow)?;
    mul_div_floor(vault_balance as u128, net_shares as u128, eff_shares)
}

/// Converts a USDC amount into asset base units rounded up: `ceil(usdc_amount * 10^decimals / price)`.
pub fn tokens_for_usdc_ceil(usdc_amount: u64, price: u64, decimals: u8) -> Result<u64> {
    mul_div_ceil(usdc_amount as u128, pow10(decimals)?, price as u128)
}

/// Computes the Thursday 00:00 UTC epoch index: `floor(unix_timestamp / EPOCH_SECONDS)`.
pub fn current_epoch(unix_timestamp: i64) -> Result<u64> {
    require!(unix_timestamp >= 0, TendError::MathOverflow);
    Ok((unix_timestamp / EPOCH_SECONDS) as u64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_mul_div_floor_and_ceil() {
        assert_eq!(mul_div_floor(7, 1, 2).unwrap(), 3);
        assert_eq!(mul_div_ceil(7, 1, 2).unwrap(), 4);
        assert_eq!(mul_div_ceil(6, 1, 2).unwrap(), 3);
        assert_eq!(mul_div_ceil(0, 50, 10_000).unwrap(), 0);
        assert!(mul_div_floor(10, 1, 0).is_err());
        assert!(mul_div_ceil(10, 1, 0).is_err());
        assert!(pow10(40).is_err());
    }

    #[test]
    fn test_asset_valuation_and_share_price() {
        // 10 tokens (9 decimals) priced at 2 USDC -> 20 USDC (REQ-12)
        assert_eq!(
            asset_value_floor(10_000_000_000, 2_000_000, 9).unwrap(),
            20_000_000
        );
        // Dust rounds down on floor and up on ceil
        assert_eq!(asset_value_floor(1, 2_000_000, 9).unwrap(), 0);
        assert_eq!(asset_value_ceil(1, 2_000_000, 9).unwrap(), 1);
        // Vault worth 200 USDC with 100 shares (+1_000 virtual offset -> 1.999990 USDC/share)
        assert_eq!(share_price(200_000_000, 100_000_000).unwrap(), 1_999_990);
        // Empty vault (0 / 0) with virtual offset starts cleanly at 1.000000 USDC/share
        assert_eq!(share_price(0, 0).unwrap(), PRICE_SCALE);
    }

    #[test]
    fn test_deposit_fee_and_swaps() {
        // 100 USDC @ 50 bps = 0.50 fee, 99.50 net (REQ-49)
        assert_eq!(calc_deposit_fee(100_000_000, 50).unwrap(), (500_000, 99_500_000));
        // 0 bps fee -> 0 fee, full net
        assert_eq!(calc_deposit_fee(100_000_000, 0).unwrap(), (0, 100_000_000));
        // Dust 1 micro-USDC with non-zero fee rounds fee UP to 1 (REQ-34)
        assert_eq!(calc_deposit_fee(1, 50).unwrap(), (1, 0));
        // 40% of 100 USDC = 40 USDC; at 2 USDC/token (9 decimals) = 20 whole tokens
        let slice = weight_slice_floor(100_000_000, 4_000).unwrap();
        assert_eq!(slice, 40_000_000);
        assert_eq!(
            tokens_for_usdc_floor(slice, 2_000_000, 9).unwrap(),
            20_000_000_000
        );
        // Overweight ceil vs underweight floor favours reserve (REQ-46)
        assert_eq!(tokens_for_usdc_floor(1, 3_000_000, 6).unwrap(), 0);
        assert_eq!(tokens_for_usdc_ceil(1, 3_000_000, 6).unwrap(), 1);
    }

    #[test]
    fn test_shares_to_mint_and_hwm() {
        // First deposit: 1:1 with net_deposit (REQ-16)
        assert_eq!(calc_shares_to_mint(100_000_000, 100_000_000, 0, 0).unwrap(), 100_000_000);
        // Subsequent deposit: 100 USDC into 200 USDC / 100 shares (with +1_000 virtual offset, REQ-17 / H-1)
        assert_eq!(
            calc_shares_to_mint(100_000_000, 100_000_000, 100_000_000, 200_000_000).unwrap(),
            50_000_249
        );
        // First/re-entry sets HWM directly; top-up uses weighted average (REQ-50)
        assert_eq!(calc_updated_hwm(0, 9_999_999, 100_000_000, 1_000_000).unwrap(), 1_000_000);
        // Alice: 100 shares @ 1.00 + 50 shares @ 2.00 -> 1.333333
        assert_eq!(
            calc_updated_hwm(100_000_000, 1_000_000, 50_000_000, 2_000_000).unwrap(),
            1_333_333
        );
    }

    #[test]
    fn test_performance_fee_and_redemption() {
        // REQ-51: 100 shares, HWM 1.00, price 1.50, 10% perf fee, 20% treasury / 80% creator
        let (fee, creator, treasury) =
            calc_performance_fee(100_000_000, 1_500_000, 1_000_000, 1_000, 2_000).unwrap();
        assert_eq!(fee, 3_333_334);
        assert_eq!(treasury, 666_666);
        assert_eq!(creator, 2_666_668);
        assert_eq!(creator + treasury, fee); // Zero supply drift (REQ-58)

        // REQ-52: at or below HWM -> 0 fee
        assert_eq!(
            calc_performance_fee(100_000_000, 1_000_000, 1_000_000, 1_000, 2_000).unwrap(),
            (0, 0, 0)
        );
        assert_eq!(
            calc_performance_fee(100_000_000, 900_000, 1_000_000, 1_000, 2_000).unwrap(),
            (0, 0, 0)
        );

        // Pro-rata redemption (REQ-26 / H-1): 50 of (100M + 1_000) shares of 10 tokens -> 4.99995 tokens
        assert_eq!(
            pro_rata_tokens_floor(10_000_000_000, 50_000_000, 100_000_000).unwrap(),
            4_999_950_000
        );
    }

    #[test]
    fn test_thursday_epoch() {
        assert_eq!(current_epoch(0).unwrap(), 0);
        assert_eq!(current_epoch(604_799).unwrap(), 0);
        assert_eq!(current_epoch(604_800).unwrap(), 1);
        assert!(current_epoch(-1).is_err());
    }
}
