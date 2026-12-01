use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, Transfer};

use crate::{
    constants::*,
    error::TendError,
    helpers::{parse_assets_with_reserve, vault_total_value},
    math::{
        asset_value_ceil, asset_value_floor, tokens_for_usdc_ceil, tokens_for_usdc_floor,
        weight_slice_floor,
    },
    state::{Config, Vault},
};

#[derive(Accounts)]
pub struct Rebalance<'info> {
    /// Vault creator requesting the weight change.
    pub creator: Signer<'info>,
    /// Global platform settings (reads `cooldown`).
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    /// Target vault PDA (`mut` because weights and `last_rebalance` are updated).
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.authority.as_ref(), &vault.vault_id.to_le_bytes()],
        bump = vault.bump,
        constraint = vault.authority == creator.key() @ TendError::NotVaultCreator,
    )]
    pub vault: Account<'info, Vault>,
    /// CHECK: Data-less Reserve PDA (`["reserve"]`) signing transfers for underweight assets.
    #[account(seeds = [RESERVE_SEED], bump)]
    pub reserve: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

impl<'info> Rebalance<'info> {
    pub fn rebalance(
        &mut self,
        new_weights: [u16; CREATOR_4_ASSET_COUNT],
        remaining_accounts: &'info [AccountInfo<'info>],
        bumps: &RebalanceBumps,
    ) -> Result<()> {
        // Check all 4 new weights are > 0 and sum to 10_000 bps (100%) (REQ-23).
        let mut weight_sum: u32 = 0;
        for &w in &new_weights {
            require!(w > 0, TendError::InvalidWeights);
            weight_sum += w as u32;
        }
        require!(
            weight_sum == BPS_DENOMINATOR as u32,
            TendError::InvalidWeights
        );

        // Enforce the platform rebalance cooldown using the on-chain clock (REQ-22).
        let now = Clock::get()?.unix_timestamp;
        let elapsed = now
            .checked_sub(self.vault.last_rebalance)
            .ok_or(TendError::CooldownActive)?;
        require!(elapsed >= self.config.cooldown, TendError::CooldownActive);

        // Validate all 4 [approved_asset, price_feed, vault_ata, reserve_ata] groups.
        let validated = parse_assets_with_reserve(
            &self.vault,
            self.vault.key(),
            self.reserve.key(),
            remaining_accounts,
        )?;
        let (vault_value, _) = vault_total_value(&validated)?;

        // Track planned transfers per asset: Vault -> Reserve and Reserve -> Vault.
        let mut to_reserve = [0u64; CREATOR_4_ASSET_COUNT];
        let mut to_vault = [0u64; CREATOR_4_ASSET_COUNT];
        let mut reserve_in_val: u128 = 0;
        let mut reserve_out_val: u128 = 0;
        let mut post_vault_value: u128 = 0;

        for (i, (&w, asset)) in new_weights.iter().zip(validated.iter()).enumerate() {
            let current_val = asset_value_floor(asset.vault_balance, asset.price, asset.decimals)?;
            let target_val = weight_slice_floor(vault_value, w)?;

            let new_balance = if current_val > target_val {
                // Overweight: send excess from Vault -> Reserve (round up to protect Reserve).
                let excess = current_val - target_val;
                let tokens_in = tokens_for_usdc_ceil(excess, asset.price, asset.decimals)?
                    .min(asset.vault_balance);
                to_reserve[i] = tokens_in;
                reserve_in_val = reserve_in_val
                    .checked_add(asset_value_floor(tokens_in, asset.price, asset.decimals)? as u128)
                    .ok_or(TendError::MathOverflow)?;
                asset.vault_balance - tokens_in
            } else if current_val < target_val {
                // Underweight: pull shortfall from Reserve -> Vault (round down to protect Reserve).
                let deficit = target_val - current_val;
                let tokens_out = tokens_for_usdc_floor(deficit, asset.price, asset.decimals)?;
                require!(
                    asset.reserve_balance >= tokens_out,
                    TendError::InsufficientReserve
                );
                to_vault[i] = tokens_out;
                reserve_out_val = reserve_out_val
                    .checked_add(asset_value_ceil(tokens_out, asset.price, asset.decimals)? as u128)
                    .ok_or(TendError::MathOverflow)?;
                asset
                    .vault_balance
                    .checked_add(tokens_out)
                    .ok_or(TendError::MathOverflow)?
            } else {
                asset.vault_balance
            };

            let after_val = asset_value_floor(new_balance, asset.price, asset.decimals)?;
            post_vault_value = post_vault_value
                .checked_add(after_val as u128)
                .ok_or(TendError::MathOverflow)?;
        }

        // Safety checks: Reserve never loses value (REQ-46), Vault never loses >1% (REQ-32).
        require!(
            reserve_in_val >= reserve_out_val,
            TendError::RebalanceValueLoss
        );
        let min_post_lhs = post_vault_value
            .checked_mul(BPS_DENOMINATOR as u128)
            .ok_or(TendError::MathOverflow)?;
        let min_post_rhs = vault_value
            .checked_mul((BPS_DENOMINATOR - REBALANCE_MAX_LOSS_BPS) as u128)
            .ok_or(TendError::MathOverflow)?;
        require!(min_post_lhs >= min_post_rhs, TendError::RebalanceValueLoss);

        // Seeds for signing as Vault PDA and Reserve PDA.
        let vault_id_bytes = self.vault.vault_id.to_le_bytes();
        let vault_seeds: &[&[u8]] = &[
            VAULT_SEED,
            self.vault.authority.as_ref(),
            &vault_id_bytes,
            &[self.vault.bump],
        ];
        let vault_signer = &[vault_seeds];
        let reserve_seeds: &[&[u8]] = &[RESERVE_SEED, &[bumps.reserve]];
        let reserve_signer = &[reserve_seeds];

        // Execute planned swaps for each of the 4 assets.
        for (i, chunk) in remaining_accounts.chunks_exact(4).enumerate() {
            if to_reserve[i] > 0 {
                token::transfer(
                    CpiContext::new_with_signer(
                        self.token_program.key(),
                        Transfer {
                            from: chunk[2].to_account_info(),
                            to: chunk[3].to_account_info(),
                            authority: self.vault.to_account_info(),
                        },
                        vault_signer,
                    ),
                    to_reserve[i],
                )?;
            } else if to_vault[i] > 0 {
                token::transfer(
                    CpiContext::new_with_signer(
                        self.token_program.key(),
                        Transfer {
                            from: chunk[3].to_account_info(),
                            to: chunk[2].to_account_info(),
                            authority: self.reserve.to_account_info(),
                        },
                        reserve_signer,
                    ),
                    to_vault[i],
                )?;
            }
        }

        // Save the new target weights and update last_rebalance timestamp (REQ-20).
        for (aw, &w) in self.vault.assets.iter_mut().zip(new_weights.iter()) {
            aw.weight_bps = w;
        }
        self.vault.last_rebalance = now;

        Ok(())
    }
}
