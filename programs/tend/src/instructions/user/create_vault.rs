use anchor_lang::{
    prelude::*,
    system_program::{self, Allocate, Assign, Transfer},
};
use anchor_spl::associated_token::{self, AssociatedToken, Create};
use anchor_spl::token::{Mint, Token};
use anchor_spl::token_2022::{
    initialize_mint2,
    spl_token_2022::{self, extension::ExtensionType},
    InitializeMint2, Token2022,
};
use anchor_spl::token_2022_extensions::{
    non_transferable_mint_initialize, permanent_delegate_initialize,
    NonTransferableMintInitialize, PermanentDelegateInitialize,
};

use crate::state::*;
use crate::constants::*;
use crate::error::TendError;

#[derive(Accounts)]
#[instruction(vault_id: u64)]
pub struct CreateVault<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(
        seeds = [CONFIG_SEED],
        bump = config.bump,
    )]
    pub config: Account<'info, Config>,
    /// CHECK: Verified via constraint to match `config.treasury`; only used as the authority when creating `treasury_shares` ATA.
    #[account(
        constraint = treasury.key() == config.treasury @ TendError::InvalidTreasuryAccount
    )]
    pub treasury: UncheckedAccount<'info>,
    #[account(
        init,
        payer = creator,
        space = Vault::DISCRIMINATOR.len() + Vault::INIT_SPACE,
        seeds = [VAULT_SEED, creator.key().as_ref(), &vault_id.to_le_bytes()],
        bump,
    )]
    pub vault: Account<'info, Vault>,
    /// CHECK: PDA address verified via seeds; allocated and initialized as a Token-2022 mint with extensions via CPI in the handler.
    #[account(
        mut,
        seeds = [SHARES_SEED, vault.key().as_ref()],
        bump,
    )]
    pub share_mint: UncheckedAccount<'info>,
    /// CHECK: Created via Associated Token Program CPI for `(creator, share_mint)` after `share_mint` is initialized; `dup` allowed when `creator == treasury`.
    #[account(
        mut,
        dup,
    )]
    pub creator_shares: UncheckedAccount<'info>,
    /// CHECK: Created via Associated Token Program CPI for `(treasury, share_mint)` after `share_mint` is initialized (if distinct from `creator`); `dup` allowed when `creator == treasury`.
    #[account(
        mut,
        dup,
    )]
    pub treasury_shares: UncheckedAccount<'info>,
    #[account(address = config.usdc_mint @ TendError::InvalidAssetAccount)]
    pub usdc_mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
    pub token_2022_program: Program<'info, Token2022>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

impl<'info> CreateVault<'info> {
    pub fn create_vault(
        &mut self,
        vault_id: u64,
        weights: [u16; 4],
        remaining_accounts: &'info [AccountInfo<'info>],
        bumps: &CreateVaultBumps
    ) -> Result<()> {
        // Validate weights, every asset must be > 0 and sum to 100%
        let mut total_weight: u32 = 0;
        for w in weights {
            require!(w > 0, TendError::InvalidWeights);
            total_weight += w as u32;
        }
        require!(total_weight == BPS_DENOMINATOR as u32, TendError::InvalidWeights);
        // Validate remaining accounts count, expect 4, and three accounts
        // in each (mint, approved_asset and vault_ata)
        require!(remaining_accounts.len() == CREATOR_4_ASSET_COUNT * 3, TendError::WrongAssetCount);

        // Every asset in remaining_accounts is passed as 3-account group
        // chunk[0] = mint info, the token's SPL mint account (eg jupSOL, BONK)
        // chunk[1] = approved_asset_info, the token's ApprovedAsser allowlist PDA
        // chunk[2] = vault_ata_info, the vault's new token account for that mint.

        // Get the assets that are held in the vault, there should be 4.
        let mut assets: Vec<AssetWeight> = Vec::with_capacity(CREATOR_4_ASSET_COUNT);
        for (i, chunk) in remaining_accounts.chunks_exact(3).enumerate() {
            let mint_info = &chunk[0];
            let approved_asset_info = &chunk[1];

            // Check that it is not USDC as USDC is 
            // not an asset that should be in a vault.
            require_keys_neq!(
                mint_info.key(),
                self.usdc_mint.key(),
                TendError::AssetNotApproved
            );
            // Deserialize ApprovedAsset first, then verify its PDA in 1 hash using the stored bump.
            let approved_asset = Account::<ApprovedAsset>::try_from(approved_asset_info)
                .map_err(|_| error!(TendError::AssetNotApproved))?;
            let expected_approved_asset_pda = Pubkey::create_program_address(
                &[ASSET_SEED, mint_info.key().as_ref(), &[approved_asset.bump]],
                &crate::ID,
            )
            .map_err(|_| error!(TendError::AssetNotApproved))?;
            require_keys_eq!(
                approved_asset_info.key(),
                expected_approved_asset_pda,
                TendError::AssetNotApproved
            );
            require!(approved_asset.active, TendError::AssetNotApproved);
            // Check that the user has not passed in the same asset twice.
            require!(
                !assets.iter().any(|a| a.mint == mint_info.key()),
                TendError::DuplicateAsset
            );
            // If all is good, push the asset to the vault collection.
            assets.push(AssetWeight {
                mint: mint_info.key(),
                weight_bps: weights[i],
            });
        }

        // Define the total byte size of the mint plus its extensions.
        let mint_space = ExtensionType::try_calculate_account_len::<spl_token_2022::state::Mint>(
            &[
                ExtensionType::NonTransferable,
                ExtensionType::PermanentDelegate,
            ],
        )?;
        // Calculate the total rent-exempt lamports for that whole account.
        let mint_rent = Rent::get()?.minimum_balance(mint_space);
        // Define the seeds for the share mint PDA.
        let vault_key = self.vault.key();
        let share_mint_seeds: &[&[u8]] = &[
            SHARES_SEED,
            vault_key.as_ref(),
            &[bumps.share_mint],
        ];
        // Initialize share_mint safely even if a troll pre-funded it with lamports (M-3):
        // check empty/system-owned, top up any missing rent, allocate TLV space, then assign to Token-2022.
        require!(
            self.share_mint.data_is_empty() && self.share_mint.owner == &system_program::ID,
            TendError::InvalidAssetAccount
        );
        let needed_lamports = mint_rent.saturating_sub(self.share_mint.lamports());
        if needed_lamports > 0 {
            system_program::transfer(
                CpiContext::new(
                    self.system_program.key(),
                    Transfer {
                        from: self.creator.to_account_info(),
                        to: self.share_mint.to_account_info(),
                    },
                ),
                needed_lamports,
            )?;
        }
        system_program::allocate(
            CpiContext::new_with_signer(
                self.system_program.key(),
                Allocate {
                    account_to_allocate: self.share_mint.to_account_info(),
                },
                &[share_mint_seeds],
            ),
            mint_space as u64,
        )?;
        system_program::assign(
            CpiContext::new_with_signer(
                self.system_program.key(),
                Assign {
                    account_to_assign: self.share_mint.to_account_info(),
                },
                &[share_mint_seeds],
            ),
            &self.token_2022_program.key(),
        )?;
        // Add the non transferable extension on to the blank mint
        non_transferable_mint_initialize(CpiContext::new(
            self.token_2022_program.key(),
            NonTransferableMintInitialize {
                token_program_id: self.token_2022_program.to_account_info(),
                mint: self.share_mint.to_account_info(),
            },
        ))?;
        // Add the permanent delegate extension on to the blank mint.
        permanent_delegate_initialize(
            CpiContext::new(
                self.token_2022_program.key(),
                PermanentDelegateInitialize {
                    token_program_id: self.token_2022_program.to_account_info(),
                    mint: self.share_mint.to_account_info(),
                },
            ),
            &vault_key,
        )?;
        // Create the mint with the two extensions attached.
        initialize_mint2(
            CpiContext::new(
                self.token_2022_program.key(),
                InitializeMint2 {
                    mint: self.share_mint.to_account_info(),
                },
            ),
            SHARE_DECIMALS,
            &vault_key,
            None,
        )?;
        // Share mint has been initialised; create creator_shares idempotently (M-3).
        associated_token::create_idempotent(CpiContext::new(
            self.associated_token_program.key(),
            Create {
                payer: self.creator.to_account_info(),
                associated_token: self.creator_shares.to_account_info(),
                authority: self.creator.to_account_info(),
                mint: self.share_mint.to_account_info(),
                system_program: self.system_program.to_account_info(),
                token_program: self.token_2022_program.to_account_info(),
            },
        ))?;
        // Create the account for the treasury's share account. 
        associated_token::create_idempotent(CpiContext::new(
            self.associated_token_program.key(),
            Create {
                payer: self.creator.to_account_info(),
                associated_token: self.treasury_shares.to_account_info(),
                authority: self.treasury.to_account_info(),
                mint: self.share_mint.to_account_info(),
                system_program: self.system_program.to_account_info(),
                token_program: self.token_2022_program.to_account_info(),
            },
        ))?;
        // Create the ATAs for the vault assets idempotently (M-3).
        for chunk in remaining_accounts.chunks_exact(3) {
            let mint_info = &chunk[0];
            let vault_ata_info = &chunk[2];

            associated_token::create_idempotent(CpiContext::new(
                self.associated_token_program.key(),
                Create {
                    payer: self.creator.to_account_info(),
                    associated_token: vault_ata_info.to_account_info(),
                    authority: self.vault.to_account_info(),
                    mint: mint_info.to_account_info(),
                    system_program: self.system_program.to_account_info(),
                    token_program: self.token_program.to_account_info(),
                },
            ))?;
        }
        // Validation, Token-2022 share_mint and the ATAs are done.
        // Now save the vaults 8 fields, recording current clock timestamp
        // for last_rebalance.
        self.vault.set_inner(Vault {
            authority: self.creator.key(),
            deposit_mint: self.usdc_mint.key(),
            share_mint: self.share_mint.key(),
            assets,
            last_rebalance: Clock::get()?.unix_timestamp,
            vault_id,
            bump: bumps.vault,
            share_mint_bump: bumps.share_mint,
        });

        Ok(())
    }
}

