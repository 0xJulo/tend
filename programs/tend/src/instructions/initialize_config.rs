use anchor_lang::prelude::*;

use crate::state::*;
use crate::constants::*;
use crate::error::TendError;

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    // The admin needs to pay to create config
    #[account(mut)]
    pub admin: Signer<'info>,
    // Create a new config account
    #[account(
        init, 
        payer = admin,
        space = Config::DISCRIMINATOR.len() + Config::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump,
    )]
    pub config: Account<'info, Config>,
    pub system_program: Program<'info, System>
}

impl <'info> InitializeConfig<'info> {
    pub fn handle_initialize_config(
        &mut self,
        cooldown: i64,
        treasury: Pubkey,
        deposit_fee_bps: u16,
        performance_fee_bps: u16,
        treasury_perf_share_bps: u16,
        bumps: &InitializeConfigBumps,
    ) -> Result<()> {
        // Cooldown cannot be negative
        require!(cooldown >= 0, TendError::InvalidCooldown);
        // Enforce safety caps on deposit fee
        require!(deposit_fee_bps <= MAX_DEPOSIT_FEE_BPS, TendError::InvalidFeeConfig);
        // Enforce safety caps on performance fee
        require!(performance_fee_bps <= MAX_PERFORMANCE_FEE_BPS, TendError::InvalidFeeConfig);
        // Enforce safety caps on treasury performance fee
        require!(treasury_perf_share_bps <= MAX_TREASURY_PERF_SHARE_BPS, TendError::InvalidFeeConfig);

        // Create new config account
        self.config.set_inner(Config {
            admin: self.admin.key(),
            cooldown,
            treasury,
            deposit_fee_bps,
            performance_fee_bps,
            treasury_perf_share_bps,
            bump: bumps.config,
        });

        Ok(())
    }
}
