use anchor_lang::prelude::*;
use anchor_spl::token::Mint;

use crate::state::*;
use crate::constants::*;
use crate::error::TendError;

#[derive(Accounts)]
pub struct RemoveAsset<'info> {
    pub admin: Signer<'info>,
    #[account(
        has_one = admin @ TendError::NotAdmin,
        seeds = [CONFIG_SEED],
        bump = config.bump
    )]
    pub config: Account<'info, Config>,
    pub mint: Account<'info, Mint>,
    #[account(
        mut,
        seeds = [ASSET_SEED, mint.key().as_ref()],
        bump = approved_asset.bump,
        constraint = approved_asset.active @ TendError::AssetNotApproved,

    )]
    pub approved_asset: Account<'info, ApprovedAsset>
}

impl <'info> RemoveAsset<'info> {
    pub fn remove_asset(&mut self) -> Result<()> {
        self.approved_asset.active = false;
        
        Ok(())
    }
}