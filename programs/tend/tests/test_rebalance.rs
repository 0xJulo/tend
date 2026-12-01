mod common;

use anchor_lang::{
    prelude::{Clock, Pubkey},
    solana_program::{
        instruction::{AccountMeta, Instruction},
        system_program,
    },
    InstructionData, ToAccountMetas,
};
use common::{
    approved_asset_pda, assert_tend_error, config_pda, price_feed_pda, reserve_pda, share_mint_pda,
    spl_ata, token_2022_ata, user_position_pda, TestEnv,
};
use solana_keypair::Keypair;
use solana_signer::Signer;
use tend::{
    error::TendError,
    math::asset_value_floor,
    state::Vault,
};

/// Shared fixture for rebalance tests: initialised platform (60s cooldown, 0 bps deposit fee),
/// 4 approved & priced assets with mixed decimals, a funded Reserve, and a creator-owned vault.
struct RebalanceFixture {
    env: TestEnv,
    creator: Keypair,
    mints: [Pubkey; 4],
    decimals: [u8; 4],
    prices: [u64; 4],
    vault: Pubkey,
}

impl RebalanceFixture {
    fn new(
        decimals: [u8; 4],
        prices: [u64; 4],
        weights: [u16; 4],
        reserve_amounts: [u64; 4],
        initial_deposit_usdc: u64,
    ) -> Self {
        let mut env = TestEnv::new();
        env.init_default_config();

        // Set deposit_fee_bps = 0 so initial_deposit_usdc lands 100% in the vault.
        let admin = env.admin.insecure_clone();
        let fee_ix = Instruction::new_with_bytes(
            tend::id(),
            &tend::instruction::UpdateConfig {
                new_admin: None,
                new_cooldown: None,
                new_treasury: None,
                new_deposit_fee_bps: Some(0),
                new_performance_fee_bps: None,
                new_treasury_perf_share_bps: None,
            }
            .data(),
            tend::accounts::UpdateConfig {
                admin: admin.pubkey(),
                config: config_pda(),
            }
            .to_account_metas(None),
        );
        env.send_ix(fee_ix, &admin, &[&admin]).unwrap();

        let usdc_mint = env.create_mint(6);
        let mints = [
            env.create_mint(decimals[0]),
            env.create_mint(decimals[1]),
            env.create_mint(decimals[2]),
            env.create_mint(decimals[3]),
        ];
        let reserve = reserve_pda();

        for i in 0..4 {
            env.approve_asset(mints[i]);
            env.set_price(mints[i], prices[i]);
            env.fund_spl(&reserve, &mints[i], reserve_amounts[i]);
        }

        let treasury_key = env.treasury.pubkey();
        let treasury_usdc = env.create_spl_ata(&treasury_key, &usdc_mint);
        let reserve_usdc = env.create_spl_ata(&reserve, &usdc_mint);

        let creator = env.create_funded_user();
        let vault = env.create_vault(&creator, usdc_mint, 1, weights, &mints);
        let share_mint = share_mint_pda(&vault);

        // Seed the vault with an initial deposit if requested.
        if initial_deposit_usdc > 0 {
            let depositor = env.create_funded_user();
            env.fund_spl(&depositor.pubkey(), &usdc_mint, initial_deposit_usdc);

            let mut dep_accounts = tend::accounts::Deposit {
                user: depositor.pubkey(),
                config: config_pda(),
                vault,
                share_mint,
                user_usdc: spl_ata(&depositor.pubkey(), &usdc_mint),
                user_shares: token_2022_ata(&depositor.pubkey(), &share_mint),
                user_position: user_position_pda(&vault, &depositor.pubkey()),
                treasury_usdc,
                reserve,
                reserve_usdc,
                token_program: anchor_spl::token::ID,
                token_2022_program: anchor_spl::token_2022::ID,
                associated_token_program: anchor_spl::associated_token::ID,
                system_program: system_program::ID,
            }
            .to_account_metas(None);

            for mint in mints {
                dep_accounts.push(AccountMeta::new_readonly(approved_asset_pda(&mint), false));
                dep_accounts.push(AccountMeta::new_readonly(price_feed_pda(&mint), false));
                dep_accounts.push(AccountMeta::new(spl_ata(&vault, &mint), false));
                dep_accounts.push(AccountMeta::new(spl_ata(&reserve, &mint), false));
            }

            let dep_ix = Instruction::new_with_bytes(
                tend::id(),
                &tend::instruction::Deposit {
                    amount: initial_deposit_usdc,
                    min_shares_out: 0,
                }
                .data(),
                dep_accounts,
            );
            env.send_ix(dep_ix, &depositor, &[&depositor])
                .expect("seed deposit should succeed");
        }

        Self {
            env,
            creator,
            mints,
            decimals,
            prices,
            vault,
        }
    }

    /// Build an `IX-05: rebalance` instruction signed by `signer`.
    fn rebalance_ix(&self, signer: Pubkey, new_weights: [u16; 4]) -> Instruction {
        let reserve = reserve_pda();
        let mut accounts = tend::accounts::Rebalance {
            creator: signer,
            config: config_pda(),
            vault: self.vault,
            reserve,
            token_program: anchor_spl::token::ID,
        }
        .to_account_metas(None);

        for mint in self.mints {
            accounts.push(AccountMeta::new_readonly(approved_asset_pda(&mint), false));
            accounts.push(AccountMeta::new_readonly(price_feed_pda(&mint), false));
            accounts.push(AccountMeta::new(spl_ata(&self.vault, &mint), false));
            accounts.push(AccountMeta::new(spl_ata(&reserve, &mint), false));
        }

        Instruction::new_with_bytes(
            tend::id(),
            &tend::instruction::Rebalance { new_weights }.data(),
            accounts,
        )
    }

    /// Compute total USDC value held by `owner` across all 4 basket assets at current fixture prices.
    fn basket_value_usdc(&self, owner: &Pubkey) -> u128 {
        let mut total: u128 = 0;
        for i in 0..4 {
            let bal = self.env.spl_balance(&spl_ata(owner, &self.mints[i]));
            total += asset_value_floor(bal, self.prices[i], self.decimals[i]).unwrap() as u128;
        }
        total
    }
}

#[test]
fn req_19_20_32_46_rebalance_updates_holdings_weights_and_timestamp() {
    // Given: $1,000 vault weighted 40/30/20/10 with mixed decimals and non-trivial prices
    let mut fx = RebalanceFixture::new(
        [6, 8, 9, 6],
        [3_000_000, 1_500_000, 7_000_000, 500_000],
        [4_000, 3_000, 2_000, 1_000],
        [10_000_000_000, 1_000_000_000_000, 10_000_000_000_000, 10_000_000_000],
        1_000_000_000, // 1,000 USDC
    );

    let reserve = reserve_pda();
    let vault_val_before = fx.basket_value_usdc(&fx.vault);
    let reserve_val_before = fx.basket_value_usdc(&reserve);

    // Warp past the 60-second cooldown
    fx.env.warp_clock(60);
    let clock: Clock = fx.env.svm.get_sysvar();

    // When: creator rebalances to 25/25/25/25
    let creator = fx.creator.insecure_clone();
    let ix = fx.rebalance_ix(creator.pubkey(), [2_500, 2_500, 2_500, 2_500]);
    fx.env
        .send_ix(ix, &creator, &[&creator])
        .expect("rebalance should succeed");

    // Then: each asset is worth 240..=260 USDC (within 1% of 250 USDC) (REQ-19)
    for i in 0..4 {
        let bal = fx.env.spl_balance(&spl_ata(&fx.vault, &fx.mints[i]));
        let val = asset_value_floor(bal, fx.prices[i], fx.decimals[i]).unwrap();
        assert!(
            (240_000_000..=260_000_000).contains(&val),
            "asset {i} value {val} outside 240..=260 USDC"
        );
    }

    // And: Vault saved the new weights and updated last_rebalance == now (REQ-20)
    let vault: Vault = fx.env.fetch_account(&fx.vault);
    assert_eq!(
        vault.assets.iter().map(|a| a.weight_bps).collect::<Vec<_>>(),
        vec![2_500, 2_500, 2_500, 2_500]
    );
    assert_eq!(vault.last_rebalance, clock.unix_timestamp);

    // And: Vault kept >= 99% of its value (REQ-32) and Reserve did not lose value (REQ-46)
    let vault_val_after = fx.basket_value_usdc(&fx.vault);
    let reserve_val_after = fx.basket_value_usdc(&reserve);
    assert!(vault_val_after * 10_000 >= vault_val_before * 9_900);
    assert!(reserve_val_after >= reserve_val_before);
}

#[test]
fn req_21_refuse_non_creator_rebalance() {
    let mut fx = RebalanceFixture::new(
        [6; 4],
        [1_000_000; 4],
        [4_000, 3_000, 2_000, 1_000],
        [10_000_000_000; 4],
        100_000_000,
    );
    fx.env.warp_clock(60);

    let attacker = fx.env.create_funded_user();
    let ix = fx.rebalance_ix(attacker.pubkey(), [2_500; 4]);
    let res = fx.env.send_ix(ix, &attacker, &[&attacker]);

    assert_tend_error(res, TendError::NotVaultCreator);
    let vault: Vault = fx.env.fetch_account(&fx.vault);
    assert_eq!(vault.assets[0].weight_bps, 4_000);
}

#[test]
fn req_22_refuse_rebalance_during_cooldown_then_allow_after() {
    let mut fx = RebalanceFixture::new(
        [6; 4],
        [1_000_000; 4],
        [4_000, 3_000, 2_000, 1_000],
        [10_000_000_000; 4],
        100_000_000,
    );
    let creator = fx.creator.insecure_clone();

    // Only 10s elapsed of 60s cooldown -> CooldownActive
    fx.env.warp_clock(10);
    let ix1 = fx.rebalance_ix(creator.pubkey(), [2_500; 4]);
    assert_tend_error(
        fx.env.send_ix(ix1, &creator, &[&creator]),
        TendError::CooldownActive,
    );

    // 59s elapsed -> still CooldownActive
    fx.env.warp_clock(49);
    let ix2 = fx.rebalance_ix(creator.pubkey(), [2_500; 4]);
    assert_tend_error(
        fx.env.send_ix(ix2, &creator, &[&creator]),
        TendError::CooldownActive,
    );

    // 60s elapsed -> succeeds!
    fx.env.warp_clock(1);
    let ix3 = fx.rebalance_ix(creator.pubkey(), [2_500; 4]);
    fx.env
        .send_ix(ix3, &creator, &[&creator])
        .expect("rebalance at exact cooldown boundary should succeed");
}

#[test]
fn req_23_refuse_invalid_weights() {
    let mut fx = RebalanceFixture::new(
        [6; 4],
        [1_000_000; 4],
        [4_000, 3_000, 2_000, 1_000],
        [10_000_000_000; 4],
        100_000_000,
    );
    fx.env.warp_clock(60);
    let creator = fx.creator.insecure_clone();

    // Sum = 9_999 -> InvalidWeights
    let ix_bad_sum = fx.rebalance_ix(creator.pubkey(), [2_500, 2_500, 2_500, 2_499]);
    assert_tend_error(
        fx.env.send_ix(ix_bad_sum, &creator, &[&creator]),
        TendError::InvalidWeights,
    );

    // Zero weight -> InvalidWeights
    let ix_zero = fx.rebalance_ix(creator.pubkey(), [5_000, 3_000, 2_000, 0]);
    assert_tend_error(
        fx.env.send_ix(ix_zero, &creator, &[&creator]),
        TendError::InvalidWeights,
    );

    // Original weights remain unchanged
    let vault: Vault = fx.env.fetch_account(&fx.vault);
    assert_eq!(vault.assets[0].weight_bps, 4_000);
}

#[test]
fn req_13_15_refuse_insufficient_reserve_and_spoofed_accounts() {
    // Given: $100 vault weighted 40/30/20/10; Reserve has 0 extra tokens of asset 3 after deposit
    let mut fx = RebalanceFixture::new(
        [6; 4],
        [1_000_000; 4],
        [4_000, 3_000, 2_000, 1_000],
        [10_000_000_000, 10_000_000_000, 10_000_000_000, 10_000_000], // exactly 10 of asset 3 (consumed by deposit)
        100_000_000,
    );
    fx.env.warp_clock(60);
    let creator = fx.creator.insecure_clone();

    // REQ-15: Rebalancing to 25/25/25/25 needs 15 more of asset 3 from empty Reserve -> InsufficientReserve
    let ix = fx.rebalance_ix(creator.pubkey(), [2_500; 4]);
    assert_tend_error(
        fx.env.send_ix(ix, &creator, &[&creator]),
        TendError::InsufficientReserve,
    );

    // REQ-13: Wrong price feed for asset 0 (index 5 = approved_asset, index 6 = price_feed) -> InvalidPriceFeed
    let mut bad_feed_ix = fx.rebalance_ix(creator.pubkey(), [2_500; 4]);
    bad_feed_ix.accounts[6] = AccountMeta::new_readonly(price_feed_pda(&fx.mints[1]), false);
    assert_tend_error(
        fx.env.send_ix(bad_feed_ix, &creator, &[&creator]),
        TendError::InvalidPriceFeed,
    );

    // REQ-33: Fake vault_ata for asset 0 (index 7) -> InvalidAssetAccount
    let fake_ata = fx.env.fund_spl(&creator.pubkey(), &fx.mints[0], 1_000_000);
    let mut bad_ata_ix = fx.rebalance_ix(creator.pubkey(), [2_500; 4]);
    bad_ata_ix.accounts[7] = AccountMeta::new(fake_ata, false);
    assert_tend_error(
        fx.env.send_ix(bad_ata_ix, &creator, &[&creator]),
        TendError::InvalidAssetAccount,
    );
}
