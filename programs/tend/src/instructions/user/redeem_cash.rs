use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::{get_associated_token_address, get_associated_token_address_with_program_id},
    token::{self, Token, TokenAccount, Transfer},
    token_2022::{self, Burn, Token2022},
    token_interface::{Mint as InterfaceMint, TokenAccount as InterfaceTokenAccount},
};

use crate::{
    constants::*,
    error::TendError,
    helpers::{is_fee_exempt, mint_perf_fee_shares, parse_assets_with_reserve, vault_total_value},
    math::{asset_value_floor, calc_performance_fee, pro_rata_tokens_floor, share_price},
    state::{Config, UserPosition, Vault},
};

#[derive(Accounts)]
pub struct RedeemCash<'info> {
    /// Investor (or creator/treasury) burning shares for USDC.
    #[account(mut)]
    pub user: Signer<'info>,
    /// Global platform settings (reads performance fee rates and treasury).
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    /// Target vault PDA (signs token transfers out of the vault and fee share minting).
    #[account(
        seeds = [VAULT_SEED, vault.authority.as_ref(), &vault.vault_id.to_le_bytes()],
        bump = vault.bump,
    )]
    pub vault: Account<'info, Vault>,
    /// Vault's Token-2022 share mint (`mut` because burning/minting updates supply).
    #[account(mut, address = vault.share_mint)]
    pub share_mint: InterfaceAccount<'info, InterfaceMint>,
    /// User's Token-2022 share ATA (`dup` allowed if user is creator or treasury).
    #[account(
        mut,
        dup,
        token::mint = share_mint,
        token::authority = user,
        token::token_program = token_2022_program,
    )]
    pub user_shares: InterfaceAccount<'info, InterfaceTokenAccount>,
    /// User's HWM position PDA (`Option` because creator & treasury are fee-exempt).
    #[account(
        seeds = [POSITION_SEED, vault.key().as_ref(), user.key().as_ref()],
        bump = user_position.bump,
    )]
    pub user_position: Option<Account<'info, UserPosition>>,
    /// User's SPL USDC account receiving the cash payout.
    #[account(
        mut,
        token::mint = vault.deposit_mint,
        token::authority = user,
    )]
    pub user_usdc: Account<'info, TokenAccount>,
    /// CHECK: Verified as creator's derived Token-2022 share ATA; only written by `mint_to` if `creator_fee_shares > 0` (H-3).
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
    /// CHECK: Verified as treasury's derived Token-2022 share ATA; only written by `mint_to` if `treasury_fee_shares > 0` (H-3).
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
    /// CHECK: Data-less Reserve PDA (`["reserve"]`) signing the USDC payout.
    #[account(seeds = [RESERVE_SEED], bump)]
    pub reserve: UncheckedAccount<'info>,
    /// Reserve's USDC ATA paying `usdc_out` to the user.
    #[account(
        mut,
        constraint = reserve_usdc.key() == get_associated_token_address(&reserve.key(), &vault.deposit_mint)
            @ TendError::InvalidAssetAccount,
    )]
    pub reserve_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub token_2022_program: Program<'info, Token2022>,
}

impl<'info> RedeemCash<'info> {
    pub fn redeem_cash(
        &mut self,
        shares: u64,
        min_usdc_out: u64,
        remaining_accounts: &'info [AccountInfo<'info>],
        bumps: &RedeemCashBumps,
    ) -> Result<()> {
        // Basic share checks (REQ-28, REQ-29).
        require!(shares > 0, TendError::ZeroAmount);
        require!(self.user_shares.amount >= shares, TendError::InsufficientShares);
        let total_shares_before = self.share_mint.supply;
        require!(total_shares_before >= shares, TendError::InsufficientShares);

        // Validate all 4 assets and compute current share price (REQ-12..14).
        let validated = parse_assets_with_reserve(
            &self.vault,
            self.vault.key(),
            self.reserve.key(),
            remaining_accounts,
        )?;
        let (vault_value, _) = vault_total_value(&validated)?;
        let current_price = share_price(vault_value, total_shares_before)?;

        // Compute performance fee shares (0 if creator/treasury or at/below HWM) (REQ-51..53).
        let (fee_shares, creator_fee_shares, treasury_fee_shares) =
            if is_fee_exempt(self.user.key(), &self.vault, &self.config) {
                (0, 0, 0)
            } else {
                let pos = self
                    .user_position
                    .as_ref()
                    .ok_or(TendError::MissingUserPosition)?;
                calc_performance_fee(
                    shares,
                    current_price,
                    pos.high_water_mark,
                    self.config.performance_fee_bps,
                    self.config.treasury_perf_share_bps,
                )?
            };
        let net_shares = shares.checked_sub(fee_shares).ok_or(TendError::MathOverflow)?;

        // Compute pro-rata tokens (Vault -> Reserve) and total USDC payout (REQ-24, REQ-30).
        let mut tokens_to_reserve = Vec::with_capacity(validated.len());
        let mut usdc_out_u128: u128 = 0;
        for asset in &validated {
            let tokens = pro_rata_tokens_floor(asset.vault_balance, net_shares, total_shares_before)?;
            let val = asset_value_floor(tokens, asset.price, asset.decimals)?;
            usdc_out_u128 = usdc_out_u128
                .checked_add(val as u128)
                .ok_or(TendError::MathOverflow)?;
            tokens_to_reserve.push(tokens);
        }
        let usdc_out = u64::try_from(usdc_out_u128).map_err(|_| error!(TendError::MathOverflow))?;

        // Enforce slippage and Reserve USDC liquidity guards (REQ-15, REQ-25).
        require!(usdc_out >= min_usdc_out, TendError::SlippageExceeded);
        require!(
            self.reserve_usdc.amount >= usdc_out,
            TendError::InsufficientReserve
        );

        // 1. Burn all redeemed shares from the user's Token-2022 share account.
        token_2022::burn(
            CpiContext::new(
                self.token_2022_program.key(),
                Burn {
                    mint: self.share_mint.to_account_info(),
                    from: self.user_shares.to_account_info(),
                    authority: self.user.to_account_info(),
                },
            ),
            shares,
        )?;

        // 2. Mint performance fee shares to creator & treasury (if any).
        if fee_shares > 0 {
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

        // 3. Transfer the user's net slice of the 4 basket tokens from Vault -> Reserve.
        let vault_id_bytes = self.vault.vault_id.to_le_bytes();
        let vault_seeds: &[&[u8]] = &[
            VAULT_SEED,
            self.vault.authority.as_ref(),
            &vault_id_bytes,
            &[self.vault.bump],
        ];
        let vault_signer = &[vault_seeds];

        for (&amount_out, chunk) in tokens_to_reserve
            .iter()
            .zip(remaining_accounts.chunks_exact(4))
        {
            if amount_out == 0 {
                continue;
            }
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
                amount_out,
            )?;
        }

        // 4. Pay USDC from Reserve -> user_usdc.
        if usdc_out > 0 {
            let reserve_seeds: &[&[u8]] = &[RESERVE_SEED, &[bumps.reserve]];
            let reserve_signer = &[reserve_seeds];
            token::transfer(
                CpiContext::new_with_signer(
                    self.token_program.key(),
                    Transfer {
                        from: self.reserve_usdc.to_account_info(),
                        to: self.user_usdc.to_account_info(),
                        authority: self.reserve.to_account_info(),
                    },
                    reserve_signer,
                ),
                usdc_out,
            )?;
        }

        Ok(())
    }
}
