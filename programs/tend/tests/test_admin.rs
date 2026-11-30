mod common;

use anchor_lang::{
    prelude::Pubkey,
    solana_program::{instruction::Instruction, system_program},
    InstructionData, ToAccountMetas,
};
use common::{assert_tend_error, config_pda, TestEnv};
use solana_signer::Signer;
use tend::{error::TendError, state::Config};

/// Helper to build an `IX-01: initialize_config` instruction cleanly.
fn initialize_config_ix(
    admin: Pubkey,
    cooldown: i64,
    treasury: Pubkey,
    deposit_fee_bps: u16,
    performance_fee_bps: u16,
    treasury_perf_share_bps: u16,
) -> Instruction {
    Instruction::new_with_bytes(
        tend::id(),
        &tend::instruction::InitializeConfig {
            cooldown,
            treasury,
            deposit_fee_bps,
            performance_fee_bps,
            treasury_perf_share_bps,
        }
        .data(),
        tend::accounts::InitializeConfig {
            admin,
            config: config_pda(),
            system_program: system_program::ID,
        }
        .to_account_metas(None),
    )
}
