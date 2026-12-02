use anchor_lang::prelude::*;

use crate::state::*;
use crate::constants::*;
use crate::error::TendError;

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    pub admin: Signer<'info>,
    #[account(
        mut,
        has_one = admin @ TendError::NotAdmin,
        seeds = [CONFIG_SEED],
        bump = config.bump,
    )]
    pub config: Account<'info, Config>
}

impl <'info> UpdateConfig<'info> {
    pub fn update_config(
        &mut self,
        new_admin: Option<Pubkey>,
        new_cooldown: Option<i64>,
        new_treasury: Option<Pubkey>,
        new_deposit_fee_bps: Option<u16>,
        new_performance_fee_bps: Option<u16>,
        new_treasury_perf_share_bps: Option<u16>,
    ) -> Result<()> {
        // Every parameter in this file is optional, and allows
        // an admin to change one part of the config without changing
        // the rest, you need to cater for each part they can update.

        // Validate all optional inputs before mutating state (Checks-Effects, RT-08 & M-4).
        if let Some(admin) = new_admin {
            require_keys_neq!(admin, Pubkey::default(), TendError::NotAdmin);
        }
        if let Some(cooldown) = new_cooldown {
            require!(
                (0..=MAX_COOLDOWN).contains(&cooldown),
                TendError::InvalidCooldown
            );
        }
        if let Some(treasury) = new_treasury {
            let (reserve_pda, _) = Pubkey::find_program_address(&[RESERVE_SEED], &crate::ID);
            require_keys_neq!(treasury, Pubkey::default(), TendError::InvalidTreasuryAccount);
            require_keys_neq!(treasury, reserve_pda, TendError::InvalidTreasuryAccount);
        }
        if let Some(deposit_fee_bps) = new_deposit_fee_bps {
            require!(deposit_fee_bps <= MAX_DEPOSIT_FEE_BPS, TendError::InvalidFeeConfig);
        }
        if let Some(performance_fee_bps) = new_performance_fee_bps {
            require!(
                performance_fee_bps <= MAX_PERFORMANCE_FEE_BPS,
                TendError::InvalidFeeConfig
            );
        }
        if let Some(treasury_perf_share_bps) = new_treasury_perf_share_bps {
            require!(
                treasury_perf_share_bps <= MAX_TREASURY_PERF_SHARE_BPS,
                TendError::InvalidFeeConfig
            );
        }

        // Apply validated updates.
        if let Some(admin) = new_admin {
            self.config.admin = admin;
        }
        if let Some(cooldown) = new_cooldown {
            self.config.cooldown = cooldown;
        }
        if let Some(treasury) = new_treasury {
            self.config.treasury = treasury;
        }
        if let Some(deposit_fee_bps) = new_deposit_fee_bps {
            self.config.deposit_fee_bps = deposit_fee_bps;
        }
        if let Some(performance_fee_bps) = new_performance_fee_bps {
            self.config.performance_fee_bps = performance_fee_bps;
        }
        if let Some(treasury_perf_share_bps) = new_treasury_perf_share_bps {
            self.config.treasury_perf_share_bps = treasury_perf_share_bps;
        }

        Ok(())
    }
}