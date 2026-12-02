use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::{
        self, get_associated_token_address, get_associated_token_address_with_program_id,
        AssociatedToken, Create,
    },
    token::{self, Token, Transfer},
    token_2022::{self, Burn, Token2022},
    token_interface::{Mint as InterfaceMint, TokenAccount as InterfaceTokenAccount},
};

use crate::{
    constants::*,
    error::TendError,
    helpers::{is_fee_exempt, mint_perf_fee_shares, validate_asset_and_vault_ata, vault_total_value},
    math::{calc_performance_fee, pro_rata_tokens_floor, share_price},
    state::{Config, UserPosition, Vault},
};

#[derive(Accounts)]
pub struct RedeemTokens<'info> {
    /// Investor (or creator/treasury) burning shares for the 4 underlying tokens.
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
    pub token_program: Program<'info, Token>,
    pub token_2022_program: Program<'info, Token2022>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

impl<'info> RedeemTokens<'info> {
    pub fn redeem_tokens(
        &mut self,
        shares: u64,
        remaining_accounts: &'info [AccountInfo<'info>],
    ) -> Result<()> {
        // Basic share checks (REQ-28, REQ-29).
        require!(shares > 0, TendError::ZeroAmount);
        require!(self.user_shares.amount >= shares, TendError::InsufficientShares);
        let total_shares_before = self.share_mint.supply;
        require!(total_shares_before >= shares, TendError::InsufficientShares);

        // Validate 4 groups of 5 accounts: [mint, approved_asset, price_feed, vault_ata, user_ata].
        require!(
            remaining_accounts.len() == self.vault.assets.len() * 5,
            TendError::InvalidAssetAccount
        );
        let mut validated = Vec::with_capacity(self.vault.assets.len());
        for (aw, chunk) in self
            .vault
            .assets
            .iter()
            .zip(remaining_accounts.chunks_exact(5))
        {
            require_keys_eq!(chunk[0].key(), aw.mint, TendError::InvalidAssetAccount);
            let entry = validate_asset_and_vault_ata(
                aw.mint,
                self.vault.key(),
                &chunk[1],
                &chunk[2],
                &chunk[3],
            )?;
            let expected_user_ata = get_associated_token_address(&self.user.key(), &aw.mint);
            require_keys_eq!(
                chunk[4].key(),
                expected_user_ata,
                TendError::InvalidAssetAccount
            );
            validated.push(entry);
        }

        // Value vault and compute performance fee shares (REQ-12..14, REQ-51..53).
        let (vault_value, _) = vault_total_value(&validated)?;
        let current_price = share_price(vault_value, total_shares_before)?;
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

        // Burn full shares from user and mint fee shares (if any).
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

        // Create each user_ata if missing and send the user's pro-rata tokens (REQ-26, REQ-30).
        let vault_id_bytes = self.vault.vault_id.to_le_bytes();
        let vault_seeds: &[&[u8]] = &[
            VAULT_SEED,
            self.vault.authority.as_ref(),
            &vault_id_bytes,
            &[self.vault.bump],
        ];
        let vault_signer = &[vault_seeds];

        for (asset, chunk) in validated.iter().zip(remaining_accounts.chunks_exact(5)) {
            let amount_out =
                pro_rata_tokens_floor(asset.vault_balance, net_shares, total_shares_before)?;
            // Skip ATA creation and transfer if dust rounds to 0 (L-2).
            if amount_out == 0 {
                continue;
            }
            associated_token::create_idempotent(CpiContext::new(
                self.associated_token_program.key(),
                Create {
                    payer: self.user.to_account_info(),
                    associated_token: chunk[4].to_account_info(),
                    authority: self.user.to_account_info(),
                    mint: chunk[0].to_account_info(),
                    system_program: self.system_program.to_account_info(),
                    token_program: self.token_program.to_account_info(),
                },
            ))?;
            token::transfer(
                CpiContext::new_with_signer(
                    self.token_program.key(),
                    Transfer {
                        from: chunk[3].to_account_info(),
                        to: chunk[4].to_account_info(),
                        authority: self.vault.to_account_info(),
                    },
                    vault_signer,
                ),
                amount_out,
            )?;
        }

        Ok(())
    }
}
