use anchor_lang::prelude::*;
use anchor_spl::token::Mint;

use crate::state::*;
use crate::constants::*;
use crate::error::TendError;

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    // The admin needs to pay to create config
    #[account(mut)]
    pub admin: Signer<'info>,
    // Official 6-decimal USDC mint enforced across all vaults (C-1)
    pub usdc_mint: Account<'info, Mint>,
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
        // USDC deposit mint must match share decimals (6) so 1:1 initial share pricing holds
        require!(
            self.usdc_mint.decimals == SHARE_DECIMALS,
            TendError::InvalidAssetAccount
        );
        // Treasury cannot be the zero address or collide with the Reserve PDA (M-4 / RT-01)
        let (reserve_pda, _) = Pubkey::find_program_address(&[RESERVE_SEED], &crate::ID);
        require_keys_neq!(treasury, Pubkey::default(), TendError::InvalidTreasuryAccount);
        require_keys_neq!(treasury, reserve_pda, TendError::InvalidTreasuryAccount);
        // Cooldown must be between 0 and MAX_COOLDOWN (30 days, RT-03 / L-4)
        require!(
            (0..=MAX_COOLDOWN).contains(&cooldown),
            TendError::InvalidCooldown
        );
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
            usdc_mint: self.usdc_mint.key(),
            deposit_fee_bps,
            performance_fee_bps,
            treasury_perf_share_bps,
            bump: bumps.config,
        });

        Ok(())
    }
}
