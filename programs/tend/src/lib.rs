pub mod constants;
pub mod error;
pub mod helpers;
pub mod instructions;
pub mod math;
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

    pub fn update_config(
        ctx: Context<UpdateConfig>,
        new_admin: Option<Pubkey>,
        new_cooldown: Option<i64>,
        new_treasury: Option<Pubkey>,
        new_deposit_fee_bps: Option<u16>,
        new_performance_fee_bps: Option<u16>,
        new_treasury_perf_share_bps: Option<u16>,
    ) -> Result<()> {
        ctx.accounts.update_config(
            new_admin,
            new_cooldown,
            new_treasury,
            new_deposit_fee_bps,
            new_performance_fee_bps,
            new_treasury_perf_share_bps,
        )
    }

    pub fn create_vault<'info>(
        ctx: Context<'info, CreateVault<'info>>,
        vault_id: u64,
        weights: [u16; 4],
    ) -> Result<()> {
        ctx.accounts.create_vault(
            vault_id,
            weights,
            ctx.remaining_accounts,
            &ctx.bumps,
        )
    }

    pub fn deposit<'info>(
        ctx: Context<'info, Deposit<'info>>,
        amount: u64,
        min_shares_out: u64,
    ) -> Result<()> {
        ctx.accounts.deposit(
            amount,
            min_shares_out,
            ctx.remaining_accounts,
            &ctx.bumps,
        )
    }

    pub fn rebalance<'info>(
        ctx: Context<'info, Rebalance<'info>>,
        new_weights: [u16; 4],
    ) -> Result<()> {
        ctx.accounts.rebalance(
            new_weights,
            ctx.remaining_accounts,
            &ctx.bumps,
        )
    }

    pub fn redeem_cash<'info>(
        ctx: Context<'info, RedeemCash<'info>>,
        shares: u64,
        min_usdc_out: u64,
    ) -> Result<()> {
        ctx.accounts.redeem_cash(
            shares,
            min_usdc_out,
            ctx.remaining_accounts,
            &ctx.bumps,
        )
    }

    pub fn redeem_tokens<'info>(
        ctx: Context<'info, RedeemTokens<'info>>,
        shares: u64,
    ) -> Result<()> {
        ctx.accounts.redeem_tokens(shares, ctx.remaining_accounts)
    }

    pub fn settle_position<'info>(
        ctx: Context<'info, SettlePosition<'info>>,
    ) -> Result<()> {
        ctx.accounts.settle_position(ctx.remaining_accounts)
    }
}
