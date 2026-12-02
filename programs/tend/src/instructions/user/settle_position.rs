use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::{
        self, get_associated_token_address_with_program_id, AssociatedToken, Create,
    },
    token_2022::{self, Burn, Token2022},
    token_interface::{Mint as InterfaceMint, TokenAccount as InterfaceTokenAccount},
};

use crate::{
    constants::*,
    error::TendError,
    helpers::{is_fee_exempt, mint_perf_fee_shares, parse_assets_vault_only, vault_total_value},
    math::{calc_performance_fee, current_epoch, share_price},
    state::{Config, UserPosition, Vault},
};

#[derive(Accounts)]
pub struct SettlePosition<'info> {
    /// Permissionless caller (keeper, creator, or any wallet).
    #[account(mut)]
    pub caller: Signer<'info>,
    /// Global platform settings (reads performance fee rates and treasury).
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    /// Target vault PDA (Permanent Delegate + share mint authority).
    #[account(
        seeds = [VAULT_SEED, vault.authority.as_ref(), &vault.vault_id.to_le_bytes()],
        bump = vault.bump,
    )]
    pub vault: Account<'info, Vault>,
    /// Vault's Token-2022 share mint (`mut` because burning/minting touches supply).
    #[account(mut, address = vault.share_mint)]
    pub share_mint: InterfaceAccount<'info, InterfaceMint>,
    /// CHECK: Target investor wallet being settled (validated via `user_position` and `user_shares`).
    pub user: UncheckedAccount<'info>,
    /// Investor's HWM position PDA (`mut` to update `high_water_mark` and `last_settled_epoch`).
    #[account(
        mut,
        seeds = [POSITION_SEED, vault.key().as_ref(), user.key().as_ref()],
        bump = user_position.bump,
    )]
    pub user_position: Account<'info, UserPosition>,
    /// Investor's Token-2022 share ATA (`mut` so Permanent Delegate can burn `fee_shares`).
    #[account(
        mut,
        token::mint = share_mint,
        token::authority = user,
        token::token_program = token_2022_program,
        constraint = user_shares.key() == get_associated_token_address_with_program_id(
            &user.key(),
            &share_mint.key(),
            &token_2022_program.key(),
        ) @ TendError::InvalidAssetAccount,
    )]
    pub user_shares: InterfaceAccount<'info, InterfaceTokenAccount>,
    /// CHECK: Vault creator wallet (needed if `creator_shares` ATA must be created).
    #[account(address = vault.authority @ TendError::InvalidAssetAccount)]
    pub creator: UncheckedAccount<'info>,
    /// CHECK: Platform treasury wallet (needed if rotated `treasury_shares` ATA must be created).
    #[account(address = config.treasury @ TendError::InvalidTreasuryAccount)]
    pub treasury: UncheckedAccount<'info>,
    /// CHECK: Creator's Token-2022 share ATA (verified below; created idempotently if needed).
    #[account(
        mut,
        dup,
        constraint = creator_shares.key() == get_associated_token_address_with_program_id(
            &vault.authority,
            &share_mint.key(),
            &token_2022_program.key(),
        ) @ TendError::InvalidAssetAccount,
    )]
    pub creator_shares: UncheckedAccount<'info>,
    /// CHECK: Treasury's Token-2022 share ATA (verified below; created idempotently if needed).
    #[account(
        mut,
        dup,
        constraint = treasury_shares.key() == get_associated_token_address_with_program_id(
            &config.treasury,
            &share_mint.key(),
            &token_2022_program.key(),
        ) @ TendError::InvalidTreasuryAccount,
    )]
    pub treasury_shares: UncheckedAccount<'info>,
    pub token_2022_program: Program<'info, Token2022>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

impl<'info> SettlePosition<'info> {
    pub fn settle_position(
        &mut self,
        remaining_accounts: &'info [AccountInfo<'info>],
    ) -> Result<()> {
        // 1. Guards: non-exempt user, new Thursday epoch, non-zero share balance (REQ-55).
        require!(
            !is_fee_exempt(self.user.key(), &self.vault, &self.config),
            TendError::FeeExemptAccount
        );
        let epoch = current_epoch(Clock::get()?.unix_timestamp)?;
        require!(
            epoch > self.user_position.last_settled_epoch,
            TendError::EpochAlreadySettled
        );
        let user_balance = self.user_shares.amount;
        require!(user_balance > 0, TendError::ZeroBalance);

        // 2. Value vault using read-only vault ATAs and compute current share price (REQ-12..14).
        let validated = parse_assets_vault_only(&self.vault, self.vault.key(), remaining_accounts)?;
        let (vault_value, _) = vault_total_value(&validated)?;
        let total_shares = self.share_mint.supply;
        require!(total_shares > 0, TendError::ZeroBalance);
        let current_price = share_price(vault_value, total_shares)?;

        // 3. If current_price > HWM: burn fee shares via Permanent Delegate and mint to creator/treasury (REQ-54).
        if current_price > self.user_position.high_water_mark {
            let (fee_shares, creator_fee_shares, treasury_fee_shares) = calc_performance_fee(
                user_balance,
                current_price,
                self.user_position.high_water_mark,
                self.config.performance_fee_bps,
                self.config.treasury_perf_share_bps,
            )?;

            if fee_shares > 0 {
                // Create creator/treasury share ATAs on demand if needed (OQ-1 rotated treasury fallback).
                if creator_fee_shares > 0 {
                    associated_token::create_idempotent(CpiContext::new(
                        self.associated_token_program.key(),
                        Create {
                            payer: self.caller.to_account_info(),
                            associated_token: self.creator_shares.to_account_info(),
                            authority: self.creator.to_account_info(),
                            mint: self.share_mint.to_account_info(),
                            system_program: self.system_program.to_account_info(),
                            token_program: self.token_2022_program.to_account_info(),
                        },
                    ))?;
                }
                if treasury_fee_shares > 0 {
                    associated_token::create_idempotent(CpiContext::new(
                        self.associated_token_program.key(),
                        Create {
                            payer: self.caller.to_account_info(),
                            associated_token: self.treasury_shares.to_account_info(),
                            authority: self.treasury.to_account_info(),
                            mint: self.share_mint.to_account_info(),
                            system_program: self.system_program.to_account_info(),
                            token_program: self.token_2022_program.to_account_info(),
                        },
                    ))?;
                }

                // Burn fee_shares directly from user_shares using Vault PDA as Permanent Delegate.
                let vault_id_bytes = self.vault.vault_id.to_le_bytes();
                let vault_seeds: &[&[u8]] = &[
                    VAULT_SEED,
                    self.vault.authority.as_ref(),
                    &vault_id_bytes,
                    &[self.vault.bump],
                ];
                token_2022::burn(
                    CpiContext::new_with_signer(
                        self.token_2022_program.key(),
                        Burn {
                            mint: self.share_mint.to_account_info(),
                            from: self.user_shares.to_account_info(),
                            authority: self.vault.to_account_info(),
                        },
                        &[vault_seeds],
                    ),
                    fee_shares,
                )?;

                // Mint exact fee_shares to creator and treasury (zero supply drift, REQ-58).
                mint_perf_fee_shares(
                    self.token_2022_program.key(),
                    self.share_mint.to_account_info(),
                    &self.vault,
                    self.vault.to_account_info(),
                    self.creator_shares.to_account_info(),
                    self.treasury_shares.to_account_info(),
                    creator_fee_shares,
                    treasury_fee_shares,
                )?;
            }

            self.user_position.high_water_mark = current_price;
        }

        // 4. Always mark this Thursday epoch as settled (REQ-54).
        self.user_position.last_settled_epoch = epoch;

        Ok(())
    }
}
