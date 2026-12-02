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
    constants::EPOCH_SECONDS,
    error::TendError,
    state::UserPosition,
};

/// Shared fixture for `IX-11: settle_position` tests.
/// Starts the clock at exactly 1 second before Thursday 00:00:00 UTC of epoch 3000.
struct SettleFixture {
    env: TestEnv,
    creator: Keypair,
    keeper: Keypair,
    usdc_mint: Pubkey,
    mints: [Pubkey; 4],
    vault: Pubkey,
    share_mint: Pubkey,
    treasury_usdc: Pubkey,
    reserve_usdc: Pubkey,
}

impl SettleFixture {
    fn new() -> Self {
        let mut env = TestEnv::new();

        // Set clock to Wednesday 23:59:59 UTC (1 second before Thursday epoch 3000).
        let mut clock: Clock = env.svm.get_sysvar();
        clock.unix_timestamp = EPOCH_SECONDS * 3_000 - 1;
        env.svm.set_sysvar(&clock);

        let usdc_mint = env.init_default_config();

        // Set deposit_fee_bps = 0 for clean 1:1 shares; keep 10% perf fee (80/20 split).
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

        let mints = [
            env.create_mint(6),
            env.create_mint(6),
            env.create_mint(6),
            env.create_mint(6),
        ];
        let reserve = reserve_pda();

        for mint in mints {
            env.approve_asset(mint);
            env.set_price(mint, 1_000_000);
            env.fund_spl(&reserve, &mint, 100_000_000_000);
        }

        let treasury_key = env.treasury.pubkey();
        let treasury_usdc = env.create_spl_ata(&treasury_key, &usdc_mint);
        let reserve_usdc = env.fund_spl(&reserve, &usdc_mint, 1_000_000_000);

        let creator = env.create_funded_user();
        let keeper = env.create_funded_user();
        let vault = env.create_vault(&creator, usdc_mint, 1, [2_500; 4], &mints);
        let share_mint = share_mint_pda(&vault);

        Self {
            env,
            creator,
            keeper,
            usdc_mint,
            mints,
            vault,
            share_mint,
            treasury_usdc,
            reserve_usdc,
        }
    }

    fn deposit_as(&mut self, user: &Keypair, amount: u64) {
        self.env.fund_spl(&user.pubkey(), &self.usdc_mint, amount);
        let reserve = reserve_pda();
        let mut accounts = tend::accounts::Deposit {
            user: user.pubkey(),
            config: config_pda(),
            vault: self.vault,
            share_mint: self.share_mint,
            user_usdc: spl_ata(&user.pubkey(), &self.usdc_mint),
            user_shares: token_2022_ata(&user.pubkey(), &self.share_mint),
            user_position: user_position_pda(&self.vault, &user.pubkey()),
            treasury_usdc: self.treasury_usdc,
            reserve,
            reserve_usdc: self.reserve_usdc,
            token_program: anchor_spl::token::ID,
            token_2022_program: anchor_spl::token_2022::ID,
            associated_token_program: anchor_spl::associated_token::ID,
            system_program: system_program::ID,
        }
        .to_account_metas(None);

        for mint in self.mints {
            accounts.push(AccountMeta::new_readonly(approved_asset_pda(&mint), false));
            accounts.push(AccountMeta::new_readonly(price_feed_pda(&mint), false));
            accounts.push(AccountMeta::new(spl_ata(&self.vault, &mint), false));
            accounts.push(AccountMeta::new(spl_ata(&reserve, &mint), false));
        }

        let ix = Instruction::new_with_bytes(
            tend::id(),
            &tend::instruction::Deposit {
                amount,
                min_shares_out: 0,
            }
            .data(),
            accounts,
        );
        self.env
            .send_ix(ix, user, &[user])
            .expect("deposit should succeed");
    }

    fn set_all_prices(&mut self, price: u64) {
        for mint in self.mints {
            self.env.set_price(mint, price);
        }
    }

    fn rotate_treasury(&mut self, new_treasury: Pubkey) {
        let admin = self.env.admin.insecure_clone();
        let ix = Instruction::new_with_bytes(
            tend::id(),
            &tend::instruction::UpdateConfig {
                new_admin: None,
                new_cooldown: None,
                new_treasury: Some(new_treasury),
                new_deposit_fee_bps: None,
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
        self.env
            .send_ix(ix, &admin, &[&admin])
            .expect("rotate_treasury should succeed");
    }

    /// Build an `IX-11: settle_position` instruction called by `caller` for `user`.
    fn settle_ix(&self, caller: Pubkey, user: Pubkey, treasury: Pubkey) -> Instruction {
        let mut accounts = tend::accounts::SettlePosition {
            caller,
            config: config_pda(),
            vault: self.vault,
            share_mint: self.share_mint,
            user,
            user_position: user_position_pda(&self.vault, &user),
            user_shares: token_2022_ata(&user, &self.share_mint),
            creator: self.creator.pubkey(),
            treasury,
            creator_shares: token_2022_ata(&self.creator.pubkey(), &self.share_mint),
            treasury_shares: token_2022_ata(&treasury, &self.share_mint),
            token_2022_program: anchor_spl::token_2022::ID,
            associated_token_program: anchor_spl::associated_token::ID,
            system_program: system_program::ID,
        }
        .to_account_metas(None);

        for mint in self.mints {
            accounts.push(AccountMeta::new_readonly(approved_asset_pda(&mint), false));
            accounts.push(AccountMeta::new_readonly(price_feed_pda(&mint), false));
            accounts.push(AccountMeta::new_readonly(spl_ata(&self.vault, &mint), false));
        }

        Instruction::new_with_bytes(
            tend::id(),
            &tend::instruction::SettlePosition {}.data(),
            accounts,
        )
    }
}

#[test]
fn req_54_55_58_thursday_payday_settles_profit_with_zero_drift() {
    // Given: Wednesday 23:59:59 UTC (epoch 2999); Alice deposits 100 USDC at $1.00
    let mut fx = SettleFixture::new();
    let alice = fx.env.create_funded_user();
    fx.deposit_as(&alice, 100_000_000);
    fx.set_all_prices(1_500_000); // Share price rises to $1.50

    let keeper = fx.keeper.insecure_clone();
    let treasury = fx.env.treasury.pubkey();

    // 1 second before Thursday 00:00 UTC -> refused (EpochAlreadySettled, REQ-55)
    let early_ix = fx.settle_ix(keeper.pubkey(), alice.pubkey(), treasury);
    assert_tend_error(
        fx.env.send_ix(early_ix, &keeper, &[&keeper]),
        TendError::EpochAlreadySettled,
    );

    // Record pre-settlement vault asset balances and share supply (REQ-58)
    let supply_before = fx.env.token_2022_supply(&fx.share_mint);
    let vault_bals_before: Vec<u64> = fx
        .mints
        .iter()
        .map(|m| fx.env.spl_balance(&spl_ata(&fx.vault, m)))
        .collect();

    // When: clock ticks +1 second into Thursday 00:00:00 UTC (epoch 3000) and keeper settles Alice
    fx.env.warp_clock(1);
    let ix = fx.settle_ix(keeper.pubkey(), alice.pubkey(), treasury);
    fx.env
        .send_ix(ix, &keeper, &[&keeper])
        .expect("Thursday settle_position should succeed");

    // Then: Alice's shares burned via Permanent Delegate; creator & treasury receive exact split (REQ-54 / H-1)
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&alice.pubkey(), &fx.share_mint)),
        96_666_688
    );
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&fx.creator.pubkey(), &fx.share_mint)),
        2_666_650
    );
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&treasury, &fx.share_mint)),
        666_662
    );

    // And: HWM raised to effective share price (~1.50) and last_settled_epoch == 3000
    let pos: UserPosition = fx
        .env
        .fetch_account(&user_position_pda(&fx.vault, &alice.pubkey()));
    assert_eq!(pos.high_water_mark, 1_499_995);
    assert_eq!(pos.last_settled_epoch, 3_000);

    // And: total share supply and all 4 vault asset balances are strictly unchanged (REQ-58)
    assert_eq!(fx.env.token_2022_supply(&fx.share_mint), supply_before);
    let vault_bals_after: Vec<u64> = fx
        .mints
        .iter()
        .map(|m| fx.env.spl_balance(&spl_ata(&fx.vault, m)))
        .collect();
    assert_eq!(vault_bals_after, vault_bals_before);

    // And: calling settle_position a second time in the same Thursday epoch is refused (REQ-55)
    let dup_ix = fx.settle_ix(keeper.pubkey(), alice.pubkey(), treasury);
    assert_tend_error(
        fx.env.send_ix(dup_ix, &keeper, &[&keeper]),
        TendError::EpochAlreadySettled,
    );
}

#[test]
fn req_54_57_underwater_settle_takes_zero_fee_and_keeps_hwm() {
    let mut fx = SettleFixture::new();
    let alice = fx.env.create_funded_user();
    fx.deposit_as(&alice, 100_000_000);
    fx.set_all_prices(750_000); // Share price drops to $0.75 < HWM $1.00
    fx.env.warp_clock(1); // Thursday epoch 3000

    let keeper = fx.keeper.insecure_clone();
    let treasury = fx.env.treasury.pubkey();
    let ix = fx.settle_ix(keeper.pubkey(), alice.pubkey(), treasury);
    fx.env
        .send_ix(ix, &keeper, &[&keeper])
        .expect("underwater settle_position should succeed");

    // 0 fee shares charged, HWM stays at 1.00, epoch advances to 3000
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&alice.pubkey(), &fx.share_mint)),
        100_000_000
    );
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&fx.creator.pubkey(), &fx.share_mint)),
        0
    );
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&treasury, &fx.share_mint)),
        0
    );
    let pos: UserPosition = fx
        .env
        .fetch_account(&user_position_pda(&fx.vault, &alice.pubkey()));
    assert_eq!(pos.high_water_mark, 1_000_000);
    assert_eq!(pos.last_settled_epoch, 3_000);
}

#[test]
fn req_55_refuse_exempt_accounts_and_zero_balance() {
    let mut fx = SettleFixture::new();
    let creator = fx.creator.insecure_clone();
    let treasury = fx.env.treasury.insecure_clone();
    let alice = fx.env.create_funded_user();

    // Creator, treasury, and Alice all deposit so each has a UserPosition PDA
    fx.deposit_as(&creator, 100_000_000);
    fx.deposit_as(&treasury, 100_000_000);
    fx.deposit_as(&alice, 100_000_000);

    // Alice redeems 100% of her shares for cash -> balance = 0
    let reserve = reserve_pda();
    let mut redeem_accounts = tend::accounts::RedeemCash {
        user: alice.pubkey(),
        config: config_pda(),
        vault: fx.vault,
        share_mint: fx.share_mint,
        user_shares: token_2022_ata(&alice.pubkey(), &fx.share_mint),
        user_position: Some(user_position_pda(&fx.vault, &alice.pubkey())),
        user_usdc: spl_ata(&alice.pubkey(), &fx.usdc_mint),
        creator_shares: token_2022_ata(&creator.pubkey(), &fx.share_mint),
        treasury_shares: token_2022_ata(&treasury.pubkey(), &fx.share_mint),
        reserve,
        reserve_usdc: fx.reserve_usdc,
        token_program: anchor_spl::token::ID,
        token_2022_program: anchor_spl::token_2022::ID,
    }
    .to_account_metas(None);
    for mint in fx.mints {
        redeem_accounts.push(AccountMeta::new_readonly(approved_asset_pda(&mint), false));
        redeem_accounts.push(AccountMeta::new_readonly(price_feed_pda(&mint), false));
        redeem_accounts.push(AccountMeta::new(spl_ata(&fx.vault, &mint), false));
        redeem_accounts.push(AccountMeta::new(spl_ata(&reserve, &mint), false));
    }
    let redeem_ix = Instruction::new_with_bytes(
        tend::id(),
        &tend::instruction::RedeemCash {
            shares: 100_000_000,
            min_usdc_out: 0,
        }
        .data(),
        redeem_accounts,
    );
    fx.env.send_ix(redeem_ix, &alice, &[&alice]).unwrap();

    // Warp into Thursday epoch 3000 and bump prices
    fx.env.warp_clock(1);
    fx.set_all_prices(2_000_000);
    let keeper = fx.keeper.insecure_clone();

    // Settling creator -> FeeExemptAccount
    assert_tend_error(
        fx.env.send_ix(
            fx.settle_ix(keeper.pubkey(), creator.pubkey(), treasury.pubkey()),
            &keeper,
            &[&keeper],
        ),
        TendError::FeeExemptAccount,
    );
    // Settling treasury -> FeeExemptAccount
    assert_tend_error(
        fx.env.send_ix(
            fx.settle_ix(keeper.pubkey(), treasury.pubkey(), treasury.pubkey()),
            &keeper,
            &[&keeper],
        ),
        TendError::FeeExemptAccount,
    );
    // Settling Alice with 0 share balance -> ZeroBalance
    assert_tend_error(
        fx.env.send_ix(
            fx.settle_ix(keeper.pubkey(), alice.pubkey(), treasury.pubkey()),
            &keeper,
            &[&keeper],
        ),
        TendError::ZeroBalance,
    );
}

#[test]
fn oq1_oq2_rotated_treasury_init_if_needed_and_creator_equals_treasury() {
    let mut fx = SettleFixture::new();
    let alice = fx.env.create_funded_user();
    fx.deposit_as(&alice, 100_000_000);

    // Rotate treasury to a brand-new wallet with NO existing share ATA (OQ-1 fallback)
    let new_treasury = fx.env.create_funded_user();
    fx.rotate_treasury(new_treasury.pubkey());
    assert!(fx
        .env
        .svm
        .get_account(&token_2022_ata(&new_treasury.pubkey(), &fx.share_mint))
        .is_none());

    fx.set_all_prices(1_500_000);
    fx.env.warp_clock(1); // Thursday epoch 3000
    let keeper = fx.keeper.insecure_clone();

    let ix1 = fx.settle_ix(keeper.pubkey(), alice.pubkey(), new_treasury.pubkey());
    fx.env
        .send_ix(ix1, &keeper, &[&keeper])
        .expect("settle with rotated treasury should auto-create treasury_shares ATA");
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&new_treasury.pubkey(), &fx.share_mint)),
        666_662
    );

    // Now rotate treasury == creator (OQ-2 `dup`), advance 1 week, raise price to $2.00
    let creator_key = fx.creator.pubkey();
    fx.rotate_treasury(creator_key);
    fx.set_all_prices(2_000_000);
    fx.env.warp_clock(EPOCH_SECONDS); // Thursday epoch 3001

    let creator_before = fx
        .env
        .token_2022_balance(&token_2022_ata(&creator_key, &fx.share_mint));
    let ix2 = fx.settle_ix(keeper.pubkey(), alice.pubkey(), creator_key);
    fx.env
        .send_ix(ix2, &keeper, &[&keeper])
        .expect("settle when creator == treasury should succeed via dup");
    assert!(
        fx.env.token_2022_balance(&token_2022_ata(&creator_key, &fx.share_mint)) > creator_before
    );
}

#[test]
fn req_13_33_refuse_spoofed_price_feed_and_fake_vault_ata() {
    let mut fx = SettleFixture::new();
    let alice = fx.env.create_funded_user();
    fx.deposit_as(&alice, 100_000_000);
    fx.set_all_prices(1_500_000);
    fx.env.warp_clock(1);

    let keeper = fx.keeper.insecure_clone();
    let treasury = fx.env.treasury.pubkey();

    // 14 named accounts -> asset 0 group is [14: approved_asset, 15: price_feed, 16: vault_ata]
    let mut bad_feed_ix = fx.settle_ix(keeper.pubkey(), alice.pubkey(), treasury);
    bad_feed_ix.accounts[15] = AccountMeta::new_readonly(price_feed_pda(&fx.mints[1]), false);
    assert_tend_error(
        fx.env.send_ix(bad_feed_ix, &keeper, &[&keeper]),
        TendError::InvalidPriceFeed,
    );

    let fake_ata = fx.env.fund_spl(&alice.pubkey(), &fx.mints[0], 1_000_000);
    let mut bad_ata_ix = fx.settle_ix(keeper.pubkey(), alice.pubkey(), treasury);
    bad_ata_ix.accounts[16] = AccountMeta::new_readonly(fake_ata, false);
    assert_tend_error(
        fx.env.send_ix(bad_ata_ix, &keeper, &[&keeper]),
        TendError::InvalidAssetAccount,
    );
}
