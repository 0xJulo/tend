use anchor_lang::prelude::*;
use anchor_spl::token::Mint;

use crate::state::*;
use crate::constants::*;
use crate::error::TendError;

#[derive(Accounts)]
pub struct ApproveAsset<'info> {
    // Pays rent to create approve asset.
    #[account(mut)]
    pub admin: Signer<'info>,
    // Already exists at this point, no init needed. 
    // Verify PDA at this step
    #[account(
        has_one = admin @ TendError::NotAdmin,
        seeds = [CONFIG_SEED],
        bump = config.bump
    )]
    pub config: Account<'info, Config>,
    pub mint: Account<'info, Mint>,
    /// CHECK: PDA verified via seeds.
    #[account(
        seeds = [PRICE_SEED, mint.key().as_ref()],
        bump,
    )]
    pub price_feed: UncheckedAccount<'info>,
    // Create the approved asset account.
    #[account(
        init,
        payer = admin,
        space = ApprovedAsset::DISCRIMINATOR.len() + ApprovedAsset::INIT_SPACE,
        seeds = [ASSET_SEED, mint.key().as_ref()],
        bump,
    )]
    pub approved_asset: Account<'info, ApprovedAsset>,   
    pub system_program: Program<'info, System>,
}

impl<'info> ApproveAsset<'info> {
    pub fn approve_asset(&mut self, bumps: &ApproveAssetBumps) -> Result<()> {
        // Block approving the platform's USDC mint as a basket asset (C-1 / RT-07).
        require_keys_neq!(
            self.mint.key(),
            self.config.usdc_mint,
            TendError::InvalidAssetAccount
        );
        // Cap decimals so downstream pow10 / u128 math can never overflow (M-4 / RT-02).
        require!(
            self.mint.decimals <= MAX_ASSET_DECIMALS,
            TendError::InvalidAssetAccount
        );
        self.approved_asset.set_inner(ApprovedAsset {
            mint: self.mint.key(),
            price_feed: self.price_feed.key(),
            decimals: self.mint.decimals,
            active: true,
            bump: bumps.approved_asset,
        });
        
        Ok(())
    }
}