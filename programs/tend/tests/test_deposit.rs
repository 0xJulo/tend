mod common;

use anchor_lang::{
    prelude::{Clock, Pubkey},
    solana_program::{
        instruction::{AccountMeta, Instruction},
        system_program,
    },
    AccountSerialize, InstructionData, ToAccountMetas,
};
use common::{
    approved_asset_pda, assert_tend_error, config_pda, price_feed_pda, reserve_pda, share_mint_pda,
    spl_ata, token_2022_ata, user_position_pda, TestEnv,
};
use solana_keypair::Keypair;
use solana_signer::Signer;
use tend::{
    constants::{EPOCH_SECONDS, PRICE_SCALE},
    error::TendError,
    state::{MockPrice, UserPosition},
};

/// Shared fixture for deposit tests: initialised platform, USDC mint, 4 approved & priced
/// assets, a funded Reserve PDA, and a newly created Creator 4 vault.
struct DepositFixture {
    env: TestEnv,
    creator: Keypair,
    usdc_mint: Pubkey,
    mints: [Pubkey; 4],
    vault: Pubkey,
    share_mint: Pubkey,
    treasury_usdc: Pubkey,
    reserve_usdc: Pubkey,
}

impl DepositFixture {
    fn new(
        decimals: [u8; 4],
        prices: [u64; 4],
        weights: [u16; 4],
        reserve_amounts: [u64; 4],
    ) -> Self {
        let mut env = TestEnv::new();
        let usdc_mint = env.init_default_config();

        let mints = [
            env.create_mint(decimals[0]),
            env.create_mint(decimals[1]),
            env.create_mint(decimals[2]),
            env.create_mint(decimals[3]),
        ];
        let reserve = reserve_pda();

        // Approve each asset, set its mock price, and fund the Reserve PDA's ATA.
        for i in 0..4 {
            env.approve_asset(mints[i]);
            env.set_price(mints[i], prices[i]);
            env.fund_spl(&reserve, &mints[i], reserve_amounts[i]);
        }

        // Create treasury and reserve USDC ATAs.
        let treasury_key = env.treasury.pubkey();
        let treasury_usdc = env.create_spl_ata(&treasury_key, &usdc_mint);
        let reserve_usdc = env.create_spl_ata(&reserve, &usdc_mint);

        let creator = env.create_funded_user();
        let vault = env.create_vault(&creator, usdc_mint, 1, weights, &mints);
        let share_mint = share_mint_pda(&vault);

        Self {
            env,
            creator,
            usdc_mint,
            mints,
            vault,
            share_mint,
            treasury_usdc,
            reserve_usdc,
        }
    }

    /// Build a standard `IX-04: deposit` instruction for `user`.
    fn deposit_ix(&self, user: Pubkey, amount: u64, min_shares_out: u64) -> Instruction {
        let reserve = reserve_pda();
        let mut accounts = tend::accounts::Deposit {
            user,
            config: config_pda(),
            vault: self.vault,
            share_mint: self.share_mint,
            user_usdc: spl_ata(&user, &self.usdc_mint),
            user_shares: token_2022_ata(&user, &self.share_mint),
            user_position: user_position_pda(&self.vault, &user),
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

        Instruction::new_with_bytes(
            tend::id(),
            &tend::instruction::Deposit {
                amount,
                min_shares_out,
            }
            .data(),
            accounts,
        )
    }

    /// Helper to update `deposit_fee_bps` via `IX-10: update_config`.
    fn set_deposit_fee_bps(&mut self, new_fee_bps: u16) {
        let admin = self.env.admin.insecure_clone();
        let ix = Instruction::new_with_bytes(
            tend::id(),
            &tend::instruction::UpdateConfig {
                new_admin: None,
                new_cooldown: None,
                new_treasury: None,
                new_deposit_fee_bps: Some(new_fee_bps),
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
            .expect("update_config should succeed");
    }

    /// Create a funded user with `usdc_amount` USDC in their ATA.
    fn funded_depositor(&mut self, usdc_amount: u64) -> Keypair {
        let user = self.env.create_funded_user();
        self.env.fund_spl(&user.pubkey(), &self.usdc_mint, usdc_amount);
        user
    }
}

#[test]
fn req_10_12_16_36_49_first_deposit_with_fee() {
    // Given: 40/30/20/10 vault, 50 bps (0.50%) deposit fee, prices $2, $1, $4, $0.50
    let mut fx = DepositFixture::new(
        [6, 8, 9, 6],
        [2_000_000, 1_000_000, 4_000_000, 500_000],
        [4_000, 3_000, 2_000, 1_000],
        [1_000_000_000, 100_000_000_000, 1_000_000_000_000, 1_000_000_000],
    );
    let alice = fx.funded_depositor(500_000_000); // 500 USDC
    let clock: Clock = fx.env.svm.get_sysvar();

    // When: Alice deposits 100 USDC (100_000_000 base units)
    let ix = fx.deposit_ix(alice.pubkey(), 100_000_000, 99_500_000);
    fx.env
        .send_ix(ix, &alice, &[&alice])
        .expect("first deposit should succeed");

    // Then: Alice's USDC drops by 100 (REQ-36), Treasury gets 0.50 (REQ-49), Reserve gets 99.50 (REQ-10)
    assert_eq!(fx.env.spl_balance(&spl_ata(&alice.pubkey(), &fx.usdc_mint)), 400_000_000);
    assert_eq!(fx.env.spl_balance(&fx.treasury_usdc), 500_000);
    assert_eq!(fx.env.spl_balance(&fx.reserve_usdc), 99_500_000);

    // And: Vault receives 40/30/20/10 slices of 99.50 USDC priced via MockPrice (REQ-10, REQ-12):
    //   asset 0 (6 dec, $2.00): 39.80 USDC -> 19.90 tokens (19_900_000)
    //   asset 1 (8 dec, $1.00): 29.85 USDC -> 29.85 tokens (2_985_000_000)
    //   asset 2 (9 dec, $4.00): 19.90 USDC -> 4.975 tokens (4_975_000_000)
    //   asset 3 (6 dec, $0.50):  9.95 USDC -> 19.90 tokens (19_900_000)
    assert_eq!(fx.env.spl_balance(&spl_ata(&fx.vault, &fx.mints[0])), 19_900_000);
    assert_eq!(fx.env.spl_balance(&spl_ata(&fx.vault, &fx.mints[1])), 2_985_000_000);
    assert_eq!(fx.env.spl_balance(&spl_ata(&fx.vault, &fx.mints[2])), 4_975_000_000);
    assert_eq!(fx.env.spl_balance(&spl_ata(&fx.vault, &fx.mints[3])), 19_900_000);

    // And: Alice receives 99.50 shares 1:1 with net_deposit (REQ-16)
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&alice.pubkey(), &fx.share_mint)),
        99_500_000
    );
    assert_eq!(fx.env.token_2022_supply(&fx.share_mint), 99_500_000);

    // And: Alice's UserPosition is created with HWM = 1.00 USDC and current epoch (REQ-50)
    let pos: UserPosition = fx
        .env
        .fetch_account(&user_position_pda(&fx.vault, &alice.pubkey()));
    assert_eq!(pos.vault, fx.vault);
    assert_eq!(pos.user, alice.pubkey());
    assert_eq!(pos.high_water_mark, PRICE_SCALE);
    assert_eq!(pos.last_settled_epoch, (clock.unix_timestamp / EPOCH_SECONDS) as u64);
}

#[test]
fn req_17_50_second_deposit_and_weighted_avg_hwm() {
    // Given: equal-weight vault with 0 bps deposit fee so numbers match the spec example cleanly
    let mut fx = DepositFixture::new(
        [6, 6, 6, 6],
        [1_000_000, 1_000_000, 1_000_000, 1_000_000],
        [2_500, 2_500, 2_500, 2_500],
        [10_000_000_000; 4],
    );
    fx.set_deposit_fee_bps(0);
    let alice = fx.funded_depositor(500_000_000);
    let bob = fx.funded_depositor(500_000_000);

    // Alice's first deposit: 100 USDC -> 100 shares at HWM 1.00
    let ix1 = fx.deposit_ix(alice.pubkey(), 100_000_000, 100_000_000);
    fx.env.send_ix(ix1, &alice, &[&alice]).unwrap();
    let initial_epoch = fx
        .env
        .fetch_account::<UserPosition>(&user_position_pda(&fx.vault, &alice.pubkey()))
        .last_settled_epoch;

    // All 4 asset prices double -> vault is now worth 200 USDC (share price = 2.00)
    for mint in fx.mints {
        fx.env.set_price(mint, 2_000_000);
    }
    // Warp clock forward by 2 weeks to prove top-up does NOT overwrite last_settled_epoch
    fx.env.warp_clock(EPOCH_SECONDS * 2);

    // When: Alice tops up with another 100 USDC at share price 2.00
    let ix2 = fx.deposit_ix(alice.pubkey(), 100_000_000, 50_000_000);
    fx.env.send_ix(ix2, &alice, &[&alice]).unwrap();

    // Then: Alice receives ~50 shares (total 150_000_249 with +1_000 virtual offset, REQ-17/H-1)
    // and weighted-avg HWM = 1.333331 (REQ-50), with last_settled_epoch untouched
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&alice.pubkey(), &fx.share_mint)),
        150_000_249
    );
    let alice_pos: UserPosition = fx
        .env
        .fetch_account(&user_position_pda(&fx.vault, &alice.pubkey()));
    assert_eq!(alice_pos.high_water_mark, 1_333_331);
    assert_eq!(alice_pos.last_settled_epoch, initial_epoch);

    // And: Bob (brand-new depositor) deposits 100 USDC -> ~50 shares with HWM ~2.00
    let ix3 = fx.deposit_ix(bob.pubkey(), 100_000_000, 50_000_000);
    fx.env.send_ix(ix3, &bob, &[&bob]).unwrap();
    let bob_shares = fx
        .env
        .token_2022_balance(&token_2022_ata(&bob.pubkey(), &fx.share_mint));
    assert!((50_000_000..=50_000_500).contains(&bob_shares));
    let bob_pos: UserPosition = fx
        .env
        .fetch_account(&user_position_pda(&fx.vault, &bob.pubkey()));
    assert!((1_999_980..=2_000_000).contains(&bob_pos.high_water_mark));
    assert_eq!(bob_pos.last_settled_epoch, initial_epoch + 2);
}

#[test]
fn oq2_treasury_self_deposit_succeeds_without_self_transfer_error() {
    // Given: vault with 50 bps deposit fee, and the treasury wallet itself holds 100 USDC
    let mut fx = DepositFixture::new(
        [6, 6, 6, 6],
        [1_000_000; 4],
        [2_500; 4],
        [10_000_000_000; 4],
    );
    let treasury = fx.env.treasury.insecure_clone();
    fx.env.fund_spl(&treasury.pubkey(), &fx.usdc_mint, 100_000_000);

    // When: treasury deposits 100 USDC (user_usdc == treasury_usdc via `dup`)
    let ix = fx.deposit_ix(treasury.pubkey(), 100_000_000, 99_500_000);
    fx.env
        .send_ix(ix, &treasury, &[&treasury])
        .expect("treasury self-deposit should succeed");

    // Then: 0.50 USDC fee stays in treasury_usdc, 99.50 goes to reserve_usdc, 99.50 shares minted
    assert_eq!(fx.env.spl_balance(&fx.treasury_usdc), 500_000);
    assert_eq!(fx.env.spl_balance(&fx.reserve_usdc), 99_500_000);
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&treasury.pubkey(), &fx.share_mint)),
        99_500_000
    );
}

#[test]
fn req_11_refuse_zero_amount() {
    let mut fx = DepositFixture::new([6; 4], [1_000_000; 4], [2_500; 4], [10_000_000_000; 4]);
    let alice = fx.funded_depositor(100_000_000);

    let ix = fx.deposit_ix(alice.pubkey(), 0, 0);
    let res = fx.env.send_ix(ix, &alice, &[&alice]);
    assert_tend_error(res, TendError::ZeroAmount);
}

#[test]
fn req_13_14_refuse_wrong_price_feed_and_zero_price() {
    let mut fx = DepositFixture::new([6; 4], [1_000_000; 4], [2_500; 4], [10_000_000_000; 4]);
    let alice = fx.funded_depositor(100_000_000);

    // REQ-13: Swap asset 0's price feed with asset 1's price feed -> InvalidPriceFeed
    let mut bad_feed_ix = fx.deposit_ix(alice.pubkey(), 100_000_000, 0);
    // Named accounts = 14; asset 0 group is indices [14..18], price_feed is index 15.
    bad_feed_ix.accounts[15] = AccountMeta::new_readonly(price_feed_pda(&fx.mints[1]), false);
    let res = fx.env.send_ix(bad_feed_ix, &alice, &[&alice]);
    assert_tend_error(res, TendError::InvalidPriceFeed);

    // REQ-14: Force asset 0's MockPrice to 0 directly in LiteSVM -> ZeroPrice
    let feed0 = price_feed_pda(&fx.mints[0]);
    let mut feed_acc = fx.env.svm.get_account(&feed0).unwrap();
    let existing: MockPrice = fx.env.fetch_account(&feed0);
    let zero_price = MockPrice {
        mint: existing.mint,
        price: 0,
        bump: existing.bump,
    };
    let mut new_data = Vec::new();
    zero_price.try_serialize(&mut new_data).unwrap();
    feed_acc.data = new_data;
    fx.env.svm.set_account(feed0, feed_acc).unwrap();

    let ix = fx.deposit_ix(alice.pubkey(), 100_000_000, 0);
    let res = fx.env.send_ix(ix, &alice, &[&alice]);
    assert_tend_error(res, TendError::ZeroPrice);
}

#[test]
fn req_15_refuse_insufficient_reserve() {
    // Given: Reserve only holds 5 tokens of asset 0, but a 100 USDC deposit needs 25
    let mut fx = DepositFixture::new(
        [6; 4],
        [1_000_000; 4],
        [2_500; 4],
        [5_000_000, 10_000_000_000, 10_000_000_000, 10_000_000_000],
    );
    fx.set_deposit_fee_bps(0);
    let alice = fx.funded_depositor(100_000_000);

    // When: Alice tries to deposit 100 USDC
    let ix = fx.deposit_ix(alice.pubkey(), 100_000_000, 0);
    let res = fx.env.send_ix(ix, &alice, &[&alice]);

    // Then: Refused with InsufficientReserve and Alice's USDC is untouched
    assert_tend_error(res, TendError::InsufficientReserve);
    assert_eq!(fx.env.spl_balance(&spl_ata(&alice.pubkey(), &fx.usdc_mint)), 100_000_000);
}

#[test]
fn req_18_refuse_slippage_exceeded() {
    let mut fx = DepositFixture::new([6; 4], [1_000_000; 4], [2_500; 4], [10_000_000_000; 4]);
    let alice = fx.funded_depositor(100_000_000);

    // Deposit of 100 USDC with 50 bps fee yields 99_500_000 shares; asking for 99_500_001 fails
    let ix = fx.deposit_ix(alice.pubkey(), 100_000_000, 99_500_001);
    let res = fx.env.send_ix(ix, &alice, &[&alice]);
    assert_tend_error(res, TendError::SlippageExceeded);
    assert_eq!(fx.env.spl_balance(&spl_ata(&alice.pubkey(), &fx.usdc_mint)), 100_000_000);
}

#[test]
fn req_35_refuse_zero_shares() {
    // Given: 9-decimal assets priced at $1; Alice seeds 4 base units -> 4 share units
    let mut fx = DepositFixture::new(
        [9; 4],
        [1_000_000; 4],
        [2_500; 4],
        [100_000_000_000; 4],
    );
    fx.set_deposit_fee_bps(0);
    let alice = fx.funded_depositor(1_000_000);
    let bob = fx.funded_depositor(1_000_000);

    let ix1 = fx.deposit_ix(alice.pubkey(), 4, 4);
    fx.env.send_ix(ix1, &alice, &[&alice]).unwrap();

    // Prices jump 1,000,000x -> vault_value = 4_000_000 vs eff_shares = 1_004 (1 share > 3,984)
    for mint in fx.mints {
        fx.env.set_price(mint, 1_000_000_000_000);
    }

    // When: Bob deposits 400 USDC base units (added_value = 400 > 0, but floor(400 * 1_004 / 4_001_000) = 0)
    let ix2 = fx.deposit_ix(bob.pubkey(), 400, 0);
    let res = fx.env.send_ix(ix2, &bob, &[&bob]);

    // Then: Refused with ZeroShares and Bob's USDC balance is unchanged
    assert_tend_error(res, TendError::ZeroShares);
    assert_eq!(fx.env.spl_balance(&spl_ata(&bob.pubkey(), &fx.usdc_mint)), 1_000_000);
}

#[test]
fn refuse_fake_vault_and_reserve_atas() {
    let mut fx = DepositFixture::new([6; 4], [1_000_000; 4], [2_500; 4], [10_000_000_000; 4]);
    let alice = fx.funded_depositor(100_000_000);
    let fake_ata = fx.env.fund_spl(&alice.pubkey(), &fx.mints[0], 10_000_000_000);

    // Swap vault_ata for asset 0 (index 16) with Alice's own ATA -> InvalidAssetAccount
    let mut bad_vault_ix = fx.deposit_ix(alice.pubkey(), 100_000_000, 0);
    bad_vault_ix.accounts[16] = AccountMeta::new(fake_ata, false);
    assert_tend_error(
        fx.env.send_ix(bad_vault_ix, &alice, &[&alice]),
        TendError::InvalidAssetAccount,
    );

    // Swap reserve_ata for asset 0 (index 17) with Alice's own ATA -> InvalidAssetAccount
    let mut bad_reserve_ix = fx.deposit_ix(alice.pubkey(), 100_000_000, 0);
    bad_reserve_ix.accounts[17] = AccountMeta::new(fake_ata, false);
    assert_tend_error(
        fx.env.send_ix(bad_reserve_ix, &alice, &[&alice]),
        TendError::InvalidAssetAccount,
    );
}

#[test]
fn h2_fee_recipient_deposit_after_earning_fees_initializes_user_position() {
    // Given: Alice deposits $100, prices rise to $1.50, and Alice redeems so Creator earns fee shares
    // BEFORE Creator ever has a UserPosition PDA (`old_shares > 0` while `user_position` is new).
    let mut fx = DepositFixture::new([6; 4], [1_000_000; 4], [2_500; 4], [10_000_000_000; 4]);
    fx.set_deposit_fee_bps(0);
    fx.env.fund_spl(&reserve_pda(), &fx.usdc_mint, 1_000_000_000);

    let alice = fx.funded_depositor(100_000_000);
    let dep_ix = fx.deposit_ix(alice.pubkey(), 100_000_000, 0);
    fx.env.send_ix(dep_ix, &alice, &[&alice]).unwrap();

    for mint in fx.mints {
        fx.env.set_price(mint, 1_500_000);
    }

    // Alice redeems 50 shares -> Creator receives performance fee shares while holding no UserPosition
    let reserve = reserve_pda();
    let treasury = fx.env.treasury.pubkey();
    let mut redeem_accounts = tend::accounts::RedeemCash {
        user: alice.pubkey(),
        config: config_pda(),
        vault: fx.vault,
        share_mint: fx.share_mint,
        user_shares: token_2022_ata(&alice.pubkey(), &fx.share_mint),
        user_position: Some(user_position_pda(&fx.vault, &alice.pubkey())),
        user_usdc: spl_ata(&alice.pubkey(), &fx.usdc_mint),
        creator_shares: token_2022_ata(&fx.creator.pubkey(), &fx.share_mint),
        treasury_shares: token_2022_ata(&treasury, &fx.share_mint),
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
            shares: 50_000_000,
            min_usdc_out: 0,
        }
        .data(),
        redeem_accounts,
    );
    fx.env.send_ix(redeem_ix, &alice, &[&alice]).unwrap();

    let creator = fx.creator.insecure_clone();
    assert!(
        fx.env
            .token_2022_balance(&token_2022_ata(&creator.pubkey(), &fx.share_mint))
            > 0
    );
    assert!(fx
        .env
        .svm
        .get_account(&user_position_pda(&fx.vault, &creator.pubkey()))
        .is_none());

    // When: Creator now deposits $100 USDC into the vault
    fx.env.fund_spl(&creator.pubkey(), &fx.usdc_mint, 100_000_000);
    let creator_dep = fx.deposit_ix(creator.pubkey(), 100_000_000, 0);
    fx.env
        .send_ix(creator_dep, &creator, &[&creator])
        .expect("creator deposit after earning fee shares should succeed");

    // Then: Creator's newly created UserPosition has valid vault, user, bump, and entry HWM (H-2)
    let pos: UserPosition = fx
        .env
        .fetch_account(&user_position_pda(&fx.vault, &creator.pubkey()));
    assert_eq!(pos.vault, fx.vault);
    assert_eq!(pos.user, creator.pubkey());
    assert_ne!(pos.bump, 0);
    assert_eq!(pos.high_water_mark, 1_500_004);
}

#[test]
fn h1_first_depositor_donation_attack_prevented() {
    // Simulate the exact H-1 red-team exploit:
    // Attacker deposits tiny seed (4 base units), directly donates $10,000 straight into vault_ata_0,
    // and waits for victim Alice to deposit $19,000 (even with min_shares_out = 0!).
    let mut fx = DepositFixture::new(
        [6; 4],
        [1_000_000; 4],
        [2_500; 4],
        [100_000_000_000; 4],
    );
    fx.set_deposit_fee_bps(0);
    fx.env.fund_spl(&reserve_pda(), &fx.usdc_mint, 100_000_000_000);

    let attacker = fx.funded_depositor(100_000_000);
    let alice = fx.funded_depositor(19_000_000_000); // $19,000 USDC

    // 1. Attacker seeds 4 micro-shares ($0.000004)
    let seed_ix = fx.deposit_ix(attacker.pubkey(), 4, 0);
    fx.env.send_ix(seed_ix, &attacker, &[&attacker]).unwrap();

    // 2. Attacker directly transfers $10,000 of asset 0 into vault_ata_0 (bypassing deposit)
    let vault_ata_0 = spl_ata(&fx.vault, &fx.mints[0]);
    fx.env.mint_spl_tokens(&fx.mints[0], &vault_ata_0, 10_000_000_000);

    // 3. Victim Alice deposits $19,000 with min_shares_out = 0 (worst-case unprotected caller)
    let alice_dep = fx.deposit_ix(alice.pubkey(), 19_000_000_000, 0);
    fx.env
        .send_ix(alice_dep, &alice, &[&alice])
        .expect("Alice deposit should succeed cleanly with virtual shares");

    let attacker_shares = fx
        .env
        .token_2022_balance(&token_2022_ata(&attacker.pubkey(), &fx.share_mint));
    let alice_shares = fx
        .env
        .token_2022_balance(&token_2022_ata(&alice.pubkey(), &fx.share_mint));

    // Helper to redeem cash for a user
    let vault = fx.vault;
    let share_mint = fx.share_mint;
    let usdc_mint = fx.usdc_mint;
    let creator_key = fx.creator.pubkey();
    let treasury = fx.env.treasury.pubkey();
    let reserve_usdc = fx.reserve_usdc;
    let mints = fx.mints;
    let build_redeem = |user: Pubkey, shares: u64| {
        let reserve = reserve_pda();
        let mut accounts = tend::accounts::RedeemCash {
            user,
            config: config_pda(),
            vault,
            share_mint,
            user_shares: token_2022_ata(&user, &share_mint),
            user_position: Some(user_position_pda(&vault, &user)),
            user_usdc: spl_ata(&user, &usdc_mint),
            creator_shares: token_2022_ata(&creator_key, &share_mint),
            treasury_shares: token_2022_ata(&treasury, &share_mint),
            reserve,
            reserve_usdc,
            token_program: anchor_spl::token::ID,
            token_2022_program: anchor_spl::token_2022::ID,
        }
        .to_account_metas(None);
        for mint in mints {
            accounts.push(AccountMeta::new_readonly(approved_asset_pda(&mint), false));
            accounts.push(AccountMeta::new_readonly(price_feed_pda(&mint), false));
            accounts.push(AccountMeta::new(spl_ata(&vault, &mint), false));
            accounts.push(AccountMeta::new(spl_ata(&reserve, &mint), false));
        }
        Instruction::new_with_bytes(
            tend::id(),
            &tend::instruction::RedeemCash {
                shares,
                min_usdc_out: 0,
            }
            .data(),
            accounts,
        )
    };

    // 4. Both attacker and Alice redeem all their shares
    let attacker_usdc_before = fx.env.spl_balance(&spl_ata(&attacker.pubkey(), &fx.usdc_mint));
    fx.env
        .send_ix(build_redeem(attacker.pubkey(), attacker_shares), &attacker, &[&attacker])
        .unwrap();
    let attacker_recovered =
        fx.env.spl_balance(&spl_ata(&attacker.pubkey(), &fx.usdc_mint)) - attacker_usdc_before;

    fx.env
        .send_ix(build_redeem(alice.pubkey(), alice_shares), &alice, &[&alice])
        .unwrap();
    let alice_recovered = fx.env.spl_balance(&spl_ata(&alice.pubkey(), &fx.usdc_mint));

    // Then: Attacker burned >99.5% of their $10,000 donation (recovered < $50)
    assert!(
        attacker_recovered < 50_000_000,
        "attacker should lose >99.5% of donation, recovered {attacker_recovered}"
    );
    // And: Alice recovers >99.89% of her $19,000 deposit (~$18,988 instead of losing $4,500!)
    assert!(
        alice_recovered > 18_980_000_000,
        "Alice should keep >99.89% of her $19k deposit, recovered {alice_recovered}"
    );
}
