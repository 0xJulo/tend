use anchor_lang::prelude::*;
use anchor_spl::token::Mint;

use crate::state::*;
use crate::constants::*;
use crate::error::TendError;

#[derive(Accounts)]
pub struct SetPrice<'info> {
    // Pays rent if price_feed is being set up
    // for the first time. 
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        has_one = admin @ TendError::NotAdmin,
        seeds = [CONFIG_SEED],
        bump = config.bump
    )]
    pub config: Account<'info, Config>,
    pub mint: Account<'info, Mint>,
    #[account(
        init_if_needed,
        payer = admin,
        space = MockPrice::DISCRIMINATOR.len() + MockPrice::INIT_SPACE,
        seeds = [PRICE_SEED, mint.key().as_ref()],
        bump,
    )]
    pub price_feed: Account<'info, MockPrice>,
    pub system_program: Program<'info, System>,
}

impl<'info> SetPrice<'info> {
    pub fn set_price(&mut self, price: u64, bumps: &SetPriceBumps) -> Result<()> {
        // Check the price is greater than 0
        require!(price > 0, TendError::ZeroPrice);
        // Create the account with set inner
        self.price_feed.set_inner(MockPrice {
            mint: self.mint.key(),
            price,
            bump: bumps.price_feed,
        });
        
        Ok(())
    }
}