pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("7NW4YgCrjiG15JzKg27jp4JgVL5WpAatTzZ9QTqFp5r7");

#[program]
pub mod tend {
    use super::*;

    pub fn initialize_config(
        ctx: Context<InitializeConfig>,
        cooldown: i64,
        treasury: Pubkey,
        deposit_fee_bps: u16,
        performance_fee_bps: u16,
        treasury_perf_share_bps: u16,
    ) -> Result<()> {
        ctx.accounts.handle_initialize_config(
            cooldown,
            treasury,
            deposit_fee_bps,
            performance_fee_bps,
            treasury_perf_share_bps,
            &ctx.bumps,
        )
    }

    pub fn approve_asset(ctx: Context<ApproveAsset>) -> Result<()> {
        ctx.accounts.approve_asset(&ctx.bumps)
    }

    pub fn set_price(ctx: Context<SetPrice>, price: u64) -> Result<()> {
        ctx.accounts.set_price(price, &ctx.bumps)
    }

    pub fn remove_asset(ctx: Context<RemoveAsset>) -> Result<()> {
        ctx.accounts.remove_asset()
    }
}
