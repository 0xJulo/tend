use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::{get_associated_token_address, AssociatedToken},
    token::{self, Token, TokenAccount, Transfer},
    token_2022::{self, MintTo, Token2022},
    token_interface::{Mint as InterfaceMint, TokenAccount as InterfaceTokenAccount},
};

use crate::{
    constants::*,
    error::TendError,
    helpers::{parse_assets_with_reserve, vault_total_value},
    math::{
        asset_value_floor, calc_deposit_fee, calc_shares_to_mint, calc_updated_hwm, current_epoch,
        share_price, tokens_for_usdc_floor, weight_slice_floor,
    },
    state::{Config, UserPosition, Vault},
};

#[derive(Accounts)]
pub struct Deposit<'info> {
    /// Investor depositing USDC (pays rent if `user_shares` or `user_position` is created).
    #[account(mut)]
    pub user: Signer<'info>,
    /// Global platform settings (reads `deposit_fee_bps` and `treasury`).
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    /// Target vault PDA (holds asset weights and signs share minting).
    #[account(
        seeds = [VAULT_SEED, vault.authority.as_ref(), &vault.vault_id.to_le_bytes()],
        bump = vault.bump,
    )]
    pub vault: Account<'info, Vault>,
    /// Vault's Token-2022 share mint (`mut` because minting updates supply).
    #[account(mut, address = vault.share_mint)]
    pub share_mint: InterfaceAccount<'info, InterfaceMint>,
    /// Investor's SPL USDC account (`dup` allowed if `user == config.treasury`).
    #[account(
        mut,
        dup,
        token::mint = vault.deposit_mint,
        token::authority = user,
    )]
    pub user_usdc: Account<'info, TokenAccount>,
    /// Investor's Token-2022 share ATA, created automatically on first deposit.
    #[account(
        init_if_needed,
        payer = user,
        associated_token::mint = share_mint,
        associated_token::authority = user,
        associated_token::token_program = token_2022_program,
    )]
    pub user_shares: InterfaceAccount<'info, InterfaceTokenAccount>,
    /// Investor's personal HWM tracking PDA (`OQ-3`: always `init_if_needed`).
    #[account(
        init_if_needed,
        payer = user,
        space = UserPosition::DISCRIMINATOR.len() + UserPosition::INIT_SPACE,
        seeds = [POSITION_SEED, vault.key().as_ref(), user.key().as_ref()],
        bump,
    )]
    pub user_position: Account<'info, UserPosition>,
    /// Treasury's USDC ATA receiving the protocol deposit fee (`REQ-49`).
    #[account(
        mut,
        dup,
        constraint = treasury_usdc.key() == get_associated_token_address(&config.treasury, &vault.deposit_mint)
            @ TendError::InvalidTreasuryAccount,
    )]
    pub treasury_usdc: Account<'info, TokenAccount>,
    /// CHECK: Data-less Reserve PDA (`["reserve"]`) signing asset transfers to the vault.
    #[account(seeds = [RESERVE_SEED], bump)]
    pub reserve: UncheckedAccount<'info>,
    /// Reserve's USDC ATA receiving `net_deposit`.
    #[account(
        mut,
        constraint = reserve_usdc.key() == get_associated_token_address(&reserve.key(), &vault.deposit_mint)
            @ TendError::InvalidAssetAccount,
    )]
    pub reserve_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub token_2022_program: Program<'info, Token2022>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

impl<'info> Deposit<'info> {
    pub fn deposit(
        &mut self,
        amount: u64,
        min_shares_out: u64,
        remaining_accounts: &'info [AccountInfo<'info>],
        bumps: &DepositBumps,
    ) -> Result<()> {
        // Reject zero-amount deposits (REQ-11).
        require!(amount > 0, TendError::ZeroAmount);

        // Validate all 4 remaining_accounts groups ([approved_asset, price_feed, vault_ata, reserve_ata]).
        let validated = parse_assets_with_reserve(
            &self.vault,
            self.vault.key(),
            self.reserve.key(),
            remaining_accounts,
        )?;
        let (vault_value_before_floor, vault_value_before_ceil) = vault_total_value(&validated)?;
        let total_shares = self.share_mint.supply;

        // Split deposit into protocol fee (rounded up) and net_deposit (REQ-49).
        let (deposit_fee, net_deposit) = calc_deposit_fee(amount, self.config.deposit_fee_bps)?;

        // Compute how many tokens of each asset move from Reserve -> Vault, verifying reserve liquidity (REQ-15).
        let mut tokens_out = Vec::with_capacity(validated.len());
        let mut added_value: u128 = 0;
        for (aw, asset) in self.vault.assets.iter().zip(validated.iter()) {
            let slice_usdc = weight_slice_floor(net_deposit as u128, aw.weight_bps)?;
            let amount_out = tokens_for_usdc_floor(slice_usdc, asset.price, asset.decimals)?;
            require!(
                asset.reserve_balance >= amount_out,
                TendError::InsufficientReserve
            );
            let asset_added = asset_value_floor(amount_out, asset.price, asset.decimals)?;
            added_value = added_value
                .checked_add(asset_added as u128)
                .ok_or(TendError::MathOverflow)?;
            tokens_out.push(amount_out);
        }

        // Compute shares minted and enforce zero-shares (REQ-35) and slippage (REQ-18) guards.
        require!(added_value > 0, TendError::ZeroShares);
        let shares_out =
            calc_shares_to_mint(net_deposit, added_value, total_shares, vault_value_before_ceil)?;
        require!(shares_out > 0, TendError::ZeroShares);
        require!(shares_out >= min_shares_out, TendError::SlippageExceeded);

        // Determine share price at entry for UserPosition HWM (virtual offset yields 1.00 on empty vault).
        let entry_price = share_price(vault_value_before_floor, total_shares)?;
        // Never allow a 0 HWM, which would charge performance fees on principal (M-1).
        require!(entry_price > 0, TendError::ZeroPrice);

        // Send deposit fee to Treasury (skip if fee is 0 or user is the treasury).
        if deposit_fee > 0 && self.user_usdc.key() != self.treasury_usdc.key() {
            token::transfer(
                CpiContext::new(
                    self.token_program.key(),
                    Transfer {
                        from: self.user_usdc.to_account_info(),
                        to: self.treasury_usdc.to_account_info(),
                        authority: self.user.to_account_info(),
                    },
                ),
                deposit_fee,
            )?;
        }

        // Send the remaining USDC (net_deposit) to the Reserve.
        if net_deposit > 0 {
            token::transfer(
                CpiContext::new(
                    self.token_program.key(),
                    Transfer {
                        from: self.user_usdc.to_account_info(),
                        to: self.reserve_usdc.to_account_info(),
                        authority: self.user.to_account_info(),
                    },
                ),
                net_deposit,
            )?;
        }

        // Seeds so our program can sign transfers on behalf of the Reserve PDA.
        let reserve_seeds: &[&[u8]] = &[RESERVE_SEED, &[bumps.reserve]];
        let reserve_signer = &[reserve_seeds];

        // Transfer each basket token from Reserve -> Vault.
        for (&amount_out, chunk) in tokens_out.iter().zip(remaining_accounts.chunks_exact(4)) {
            if amount_out == 0 {
                continue;
            }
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
                amount_out,
            )?;
        }

        // Seeds so our program can sign as the Vault PDA (the share mint authority).
        let vault_id_bytes = self.vault.vault_id.to_le_bytes();
        let vault_seeds: &[&[u8]] = &[
            VAULT_SEED,
            self.vault.authority.as_ref(),
            &vault_id_bytes,
            &[self.vault.bump],
        ];
        let vault_signer = &[vault_seeds];

        // Mint the new Token-2022 share tokens into the user's share account.
        token_2022::mint_to(
            CpiContext::new_with_signer(
                self.token_2022_program.key(),
                MintTo {
                    mint: self.share_mint.to_account_info(),
                    to: self.user_shares.to_account_info(),
                    authority: self.vault.to_account_info(),
                },
                vault_signer,
            ),
            shares_out,
        )?;

        // Read the user's pre-deposit share balance (Anchor hasn't reloaded user_shares after mint_to).
        let old_shares = self.user_shares.amount;
        let pos = &mut self.user_position;
        let is_new = pos.vault == Pubkey::default();

        if is_new || old_shares == 0 {
            // Brand-new UserPosition or re-entry from 0 shares: populate all fields and fresh baseline (H-2).
            pos.vault = self.vault.key();
            pos.user = self.user.key();
            pos.high_water_mark = entry_price;
            pos.last_settled_epoch = current_epoch(Clock::get()?.unix_timestamp)?;
            pos.bump = bumps.user_position;
        } else {
            // Top-up: blend old and new prices into a weighted-average HWM; keep last_settled_epoch unchanged.
            pos.high_water_mark =
                calc_updated_hwm(old_shares, pos.high_water_mark, shares_out, entry_price)?;
        }

        Ok(())
    }
}
