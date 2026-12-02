mod common;

use anchor_lang::{
    prelude::Pubkey,
    solana_program::{
        instruction::{AccountMeta, Instruction},
        system_program,
    },
    InstructionData, ToAccountMetas,
};
use common::{
    approved_asset_pda, assert_tend_error, config_pda, price_feed_pda, reserve_pda,
    set_cu_limit_ix, share_mint_pda, spl_ata, token_2022_ata, user_position_pda, TestEnv,
};
use solana_keypair::Keypair;
use solana_signer::Signer;
use tend::{
    error::TendError,
    state::UserPosition,
};

/// Shared fixture for `IX-06: redeem_cash` and `IX-07: redeem_tokens` tests.
/// Default config: 0 bps deposit fee (for clean numbers), 1000 bps (10%) perf fee,
/// 2000 bps (20%) treasury split (80% creator / 20% treasury).
struct RedeemFixture {
    env: TestEnv,
    creator: Keypair,
    usdc_mint: Pubkey,
    mints: [Pubkey; 4],
    vault: Pubkey,
    share_mint: Pubkey,
    treasury_usdc: Pubkey,
    reserve_usdc: Pubkey,
}

impl RedeemFixture {
    fn new(reserve_usdc_amount: u64) -> Self {
        let mut env = TestEnv::new();
        let usdc_mint = env.init_default_config();

        // Set deposit_fee_bps = 0 so deposits mint 1:1 shares cleanly while keeping 10% perf fee (80/20).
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
            env.set_price(mint, 1_000_000); // $1.00 each
            env.fund_spl(&reserve, &mint, 100_000_000_000);
        }

        let treasury_key = env.treasury.pubkey();
        let treasury_usdc = env.create_spl_ata(&treasury_key, &usdc_mint);
        let reserve_usdc = env.fund_spl(&reserve, &usdc_mint, reserve_usdc_amount);

        let creator = env.create_funded_user();
        let vault = env.create_vault(&creator, usdc_mint, 1, [2_500; 4], &mints);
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

    /// Create a user, fund them with `amount` USDC, and deposit it into the vault.
    fn deposit_as_new_user(&mut self, amount: u64) -> Keypair {
        let user = self.env.create_funded_user();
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
            .send_ix(ix, &user, &[&user])
            .expect("deposit should succeed");
        user
    }

    /// Update all 4 asset mock prices simultaneously.
    fn set_all_prices(&mut self, price: u64) {
        for mint in self.mints {
            self.env.set_price(mint, price);
        }
    }

    /// Build an `IX-06: redeem_cash` instruction.
    fn redeem_cash_ix(
        &self,
        user: Pubkey,
        user_position: Option<Pubkey>,
        shares: u64,
        min_usdc_out: u64,
    ) -> Instruction {
        let reserve = reserve_pda();
        let treasury = self.env.treasury.pubkey();
        let mut accounts = tend::accounts::RedeemCash {
            user,
            config: config_pda(),
            vault: self.vault,
            share_mint: self.share_mint,
            user_shares: token_2022_ata(&user, &self.share_mint),
            user_position,
            user_usdc: spl_ata(&user, &self.usdc_mint),
            creator_shares: token_2022_ata(&self.creator.pubkey(), &self.share_mint),
            treasury_shares: token_2022_ata(&treasury, &self.share_mint),
            reserve,
            reserve_usdc: self.reserve_usdc,
            token_program: anchor_spl::token::ID,
            token_2022_program: anchor_spl::token_2022::ID,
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
            &tend::instruction::RedeemCash {
                shares,
                min_usdc_out,
            }
            .data(),
            accounts,
        )
    }

    /// Build an `IX-07: redeem_tokens` instruction.
    fn redeem_tokens_ix(
        &self,
        user: Pubkey,
        user_position: Option<Pubkey>,
        shares: u64,
    ) -> Instruction {
        let treasury = self.env.treasury.pubkey();
        let mut accounts = tend::accounts::RedeemTokens {
            user,
            config: config_pda(),
            vault: self.vault,
            share_mint: self.share_mint,
            user_shares: token_2022_ata(&user, &self.share_mint),
            user_position,
            creator_shares: token_2022_ata(&self.creator.pubkey(), &self.share_mint),
            treasury_shares: token_2022_ata(&treasury, &self.share_mint),
            token_program: anchor_spl::token::ID,
            token_2022_program: anchor_spl::token_2022::ID,
            associated_token_program: anchor_spl::associated_token::ID,
            system_program: system_program::ID,
        }
        .to_account_metas(None);

        for mint in self.mints {
            accounts.push(AccountMeta::new_readonly(mint, false));
            accounts.push(AccountMeta::new_readonly(approved_asset_pda(&mint), false));
            accounts.push(AccountMeta::new_readonly(price_feed_pda(&mint), false));
            accounts.push(AccountMeta::new(spl_ata(&self.vault, &mint), false));
            accounts.push(AccountMeta::new(spl_ata(&user, &mint), false));
        }

        Instruction::new_with_bytes(
            tend::id(),
            &tend::instruction::RedeemTokens { shares }.data(),
            accounts,
        )
    }
}

#[test]
fn req_24_51_redeem_cash_with_performance_fee() {
    // Given: Alice deposits 100 USDC at $1.00 -> 100 shares, HWM = 1.00; price rises to $1.50
    let mut fx = RedeemFixture::new(1_000_000_000);
    let alice = fx.deposit_as_new_user(100_000_000);
    fx.set_all_prices(1_500_000); // vault worth $150, share price = 1.50

    // When: Alice redeems all 100 shares for cash (10% perf fee, 80/20 creator/treasury split)
    let pos = user_position_pda(&fx.vault, &alice.pubkey());
    let ix = fx.redeem_cash_ix(alice.pubkey(), Some(pos), 100_000_000, 144_000_000);
    fx.env
        .send_ix(ix, &alice, &[&alice])
        .expect("redeem_cash should succeed");

    // Then: Alice's 100 shares are burned; fee_shares = ceil(100M * 0.50 * 1000 / (1.50 * 10000)) = 3_333_334
    //   treasury_fee_shares = floor(3_333_334 * 2000 / 10000) = 666_666
    //   creator_fee_shares  = 3_333_334 - 666_666 = 2_666_668
    let creator_shares = fx
        .env
        .token_2022_balance(&token_2022_ata(&fx.creator.pubkey(), &fx.share_mint));
    let treasury_shares = fx
        .env
        .token_2022_balance(&token_2022_ata(&fx.env.treasury.pubkey(), &fx.share_mint));
    assert_eq!(fx.env.token_2022_balance(&token_2022_ata(&alice.pubkey(), &fx.share_mint)), 0);
    assert_eq!(creator_shares, 2_666_650);
    assert_eq!(treasury_shares, 666_662);
    assert_eq!(fx.env.token_2022_supply(&fx.share_mint), 3_333_312);

    // And: Alice receives ~$145 USDC (value of ~96.666688 net shares with +1_000 virtual offset)
    let alice_usdc = fx.env.spl_balance(&spl_ata(&alice.pubkey(), &fx.usdc_mint));
    assert!((144_995_000..=145_000_000).contains(&alice_usdc));
}

#[test]
fn req_24_27_52_redeem_cash_underwater_and_partial_keeps_hwm() {
    // Given: Alice deposits 100 USDC at $1.00 (HWM = 1.00); prices drop to $0.80 (underwater)
    let mut fx = RedeemFixture::new(1_000_000_000);
    let alice = fx.deposit_as_new_user(100_000_000);
    fx.set_all_prices(800_000); // vault worth $80, share price = 0.80 < HWM 1.00

    // When: Alice partially redeems 50 of her 100 shares for cash
    let pos_key = user_position_pda(&fx.vault, &alice.pubkey());
    let ix = fx.redeem_cash_ix(alice.pubkey(), Some(pos_key), 50_000_000, 39_999_000);
    fx.env
        .send_ix(ix, &alice, &[&alice])
        .expect("underwater partial redeem_cash should succeed");

    // Then: 0 fee shares minted (REQ-52), Alice gets ~$40 USDC and keeps 50 shares (REQ-27)
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&fx.creator.pubkey(), &fx.share_mint)),
        0
    );
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&fx.env.treasury.pubkey(), &fx.share_mint)),
        0
    );
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&alice.pubkey(), &fx.share_mint)),
        50_000_000
    );
    let alice_usdc = fx.env.spl_balance(&spl_ata(&alice.pubkey(), &fx.usdc_mint));
    assert!((39_999_000..=40_000_000).contains(&alice_usdc));

    // And: Alice's HWM stays unchanged at 1.00 USDC on partial redemption
    let pos: UserPosition = fx.env.fetch_account(&pos_key);
    assert_eq!(pos.high_water_mark, 1_000_000);
}

#[test]
fn req_26_51_52_redeem_tokens_creates_atas_and_sends_pro_rata() {
    // Given: Alice deposits 100 USDC (25 of each token), prices rise to $1.50
    let mut fx = RedeemFixture::new(1_000_000_000);
    let alice = fx.deposit_as_new_user(100_000_000);
    fx.set_all_prices(1_500_000);

    // Alice has NO token ATAs for the 4 basket assets yet
    for mint in fx.mints {
        assert!(fx.env.svm.get_account(&spl_ata(&alice.pubkey(), &mint)).is_none());
    }

    // When: Alice redeems 100 shares for tokens (10% perf fee, +1_000 virtual offset)
    let pos_key = user_position_pda(&fx.vault, &alice.pubkey());
    let ix = fx.redeem_tokens_ix(alice.pubkey(), Some(pos_key), 100_000_000);
    fx.env
        .send_ixs(&[set_cu_limit_ix(400_000), ix], &alice, &[&alice])
        .expect("redeem_tokens should succeed");

    // Then: all 4 user ATAs were auto-created and hold floor(25_000_000 * 96_666_688 / 100_001_000) = 24_166_430
    for mint in fx.mints {
        assert_eq!(fx.env.spl_balance(&spl_ata(&alice.pubkey(), &mint)), 24_166_430);
    }
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&fx.creator.pubkey(), &fx.share_mint)),
        2_666_650
    );
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&fx.env.treasury.pubkey(), &fx.share_mint)),
        666_662
    );
}

#[test]
fn req_53_oq2_creator_and_treasury_redeem_fee_exempt_without_user_position() {
    // Given: Alice deposits 100 USDC, price rises to $1.50, Alice redeems -> creator & treasury earn fee shares
    let mut fx = RedeemFixture::new(1_000_000_000);
    let alice = fx.deposit_as_new_user(100_000_000);
    fx.set_all_prices(1_500_000);
    let alice_pos = user_position_pda(&fx.vault, &alice.pubkey());
    let alice_ix = fx.redeem_cash_ix(alice.pubkey(), Some(alice_pos), 100_000_000, 0);
    fx.env.send_ix(alice_ix, &alice, &[&alice]).unwrap();

    // Prices double again to $3.00! Neither creator nor treasury has a UserPosition PDA.
    fx.set_all_prices(3_000_000);
    let creator = fx.creator.insecure_clone();
    let treasury = fx.env.treasury.insecure_clone();
    fx.env.create_spl_ata(&creator.pubkey(), &fx.usdc_mint);

    let creator_bal = fx
        .env
        .token_2022_balance(&token_2022_ata(&creator.pubkey(), &fx.share_mint));
    let treasury_bal = fx
        .env
        .token_2022_balance(&token_2022_ata(&treasury.pubkey(), &fx.share_mint));

    // When: Creator redeems all fee shares for CASH with user_position = None (`dup` on creator_shares)
    let creator_ix = fx.redeem_cash_ix(creator.pubkey(), None, creator_bal, 0);
    fx.env
        .send_ix(creator_ix, &creator, &[&creator])
        .expect("creator fee-exempt redeem_cash should succeed");

    // Then: 0 fee shares minted to treasury, creator holds 0 shares and received full USDC value
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&creator.pubkey(), &fx.share_mint)),
        0
    );
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&treasury.pubkey(), &fx.share_mint)),
        treasury_bal
    );
    assert!(fx.env.spl_balance(&spl_ata(&creator.pubkey(), &fx.usdc_mint)) > 7_900_000);

    // When: Treasury redeems all fee shares for TOKENS with user_position = None (`dup` on treasury_shares)
    let treasury_ix = fx.redeem_tokens_ix(treasury.pubkey(), None, treasury_bal);
    fx.env
        .send_ixs(&[set_cu_limit_ix(400_000), treasury_ix], &treasury, &[&treasury])
        .expect("treasury fee-exempt redeem_tokens should succeed");

    // Then: 0 fee shares minted to creator, total share supply is now 0, and treasury received all remaining vault tokens
    assert_eq!(fx.env.token_2022_supply(&fx.share_mint), 0);
    for mint in fx.mints {
        assert!(fx.env.spl_balance(&spl_ata(&treasury.pubkey(), &mint)) > 0);
    }
}

#[test]
fn req_13_15_25_28_29_51_redeem_refusals() {
    // Given: Reserve starts with only 5 USDC (plus Alice's 100 USDC deposit = 105 USDC total)
    let mut fx = RedeemFixture::new(5_000_000);
    let alice = fx.deposit_as_new_user(100_000_000);
    let pos_key = user_position_pda(&fx.vault, &alice.pubkey());

    // REQ-29: ZeroAmount on both redeem_cash and redeem_tokens
    assert_tend_error(
        fx.env.send_ix(fx.redeem_cash_ix(alice.pubkey(), Some(pos_key), 0, 0), &alice, &[&alice]),
        TendError::ZeroAmount,
    );
    assert_tend_error(
        fx.env.send_ix(fx.redeem_tokens_ix(alice.pubkey(), Some(pos_key), 0), &alice, &[&alice]),
        TendError::ZeroAmount,
    );

    // REQ-28: InsufficientShares (asking to redeem 101 when holding 100)
    assert_tend_error(
        fx.env.send_ix(
            fx.redeem_cash_ix(alice.pubkey(), Some(pos_key), 101_000_000, 0),
            &alice,
            &[&alice],
        ),
        TendError::InsufficientShares,
    );
    assert_tend_error(
        fx.env.send_ix(
            fx.redeem_tokens_ix(alice.pubkey(), Some(pos_key), 101_000_000),
            &alice,
            &[&alice],
        ),
        TendError::InsufficientShares,
    );

    // REQ-51 / OQ-4: Non-exempt user omitting user_position -> MissingUserPosition
    assert_tend_error(
        fx.env.send_ix(
            fx.redeem_cash_ix(alice.pubkey(), None, 50_000_000, 0),
            &alice,
            &[&alice],
        ),
        TendError::MissingUserPosition,
    );
    assert_tend_error(
        fx.env.send_ix(
            fx.redeem_tokens_ix(alice.pubkey(), None, 50_000_000),
            &alice,
            &[&alice],
        ),
        TendError::MissingUserPosition,
    );

    // REQ-25: SlippageExceeded on redeem_cash (50 shares worth $50, min = $51)
    assert_tend_error(
        fx.env.send_ix(
            fx.redeem_cash_ix(alice.pubkey(), Some(pos_key), 50_000_000, 51_000_000),
            &alice,
            &[&alice],
        ),
        TendError::SlippageExceeded,
    );

    // REQ-15: InsufficientReserve when prices rise to $2 (net payout ~$190 > 105 USDC in Reserve)
    fx.set_all_prices(2_000_000);
    assert_tend_error(
        fx.env.send_ix(
            fx.redeem_cash_ix(alice.pubkey(), Some(pos_key), 100_000_000, 0),
            &alice,
            &[&alice],
        ),
        TendError::InsufficientReserve,
    );

    // REQ-13: Spoofed price feed on redeem_cash (13 named accounts -> asset 0 price_feed is index 14)
    let mut bad_feed_ix = fx.redeem_cash_ix(alice.pubkey(), Some(pos_key), 10_000_000, 0);
    bad_feed_ix.accounts[14] = AccountMeta::new_readonly(price_feed_pda(&fx.mints[1]), false);
    assert_tend_error(
        fx.env.send_ix(bad_feed_ix, &alice, &[&alice]),
        TendError::InvalidPriceFeed,
    );

    // REQ-33: Fake vault_ata on redeem_tokens (12 named accounts -> asset 0 vault_ata is index 15)
    let fake_ata = fx.env.fund_spl(&alice.pubkey(), &fx.mints[0], 1_000_000);
    let mut bad_ata_ix = fx.redeem_tokens_ix(alice.pubkey(), Some(pos_key), 10_000_000);
    bad_ata_ix.accounts[15] = AccountMeta::new(fake_ata, false);
    assert_tend_error(
        fx.env.send_ix(bad_ata_ix, &alice, &[&alice]),
        TendError::InvalidAssetAccount,
    );

    // Verify Alice's 100 shares are still completely intact after all failed attempts
    assert_eq!(
        fx.env.token_2022_balance(&token_2022_ata(&alice.pubkey(), &fx.share_mint)),
        100_000_000
    );
}

#[test]
fn h3_zero_fee_redemptions_succeed_when_rotated_treasury_share_ata_missing() {
    // Given: Alice deposits $100 at $1.00, then admin rotates config.treasury to a new wallet
    // whose Token-2022 share ATA has NOT been created yet.
    let mut fx = RedeemFixture::new(1_000_000_000);
    let alice = fx.deposit_as_new_user(100_000_000);
    let new_treasury = fx.env.create_funded_user();

    let admin = fx.env.admin.insecure_clone();
    let rotate_ix = Instruction::new_with_bytes(
        tend::id(),
        &tend::instruction::UpdateConfig {
            new_admin: None,
            new_cooldown: None,
            new_treasury: Some(new_treasury.pubkey()),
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
    fx.env.send_ix(rotate_ix, &admin, &[&admin]).unwrap();
    assert!(fx
        .env
        .svm
        .get_account(&token_2022_ata(&new_treasury.pubkey(), &fx.share_mint))
        .is_none());

    // Drop prices slightly to $0.90 so both redemptions are genuinely underwater (0 perf fee).
    fx.set_all_prices(900_000);

    // Replace fixture's treasury keypair so redeem helpers derive the rotated treasury ATA.
    fx.env.treasury = new_treasury;
    let pos_key = user_position_pda(&fx.vault, &alice.pubkey());

    // When: Alice redeems 50 shares for CASH underwater (0 perf fee) -> succeeds despite missing ATA (H-3)
    let cash_ix = fx.redeem_cash_ix(alice.pubkey(), Some(pos_key), 50_000_000, 44_999_000);
    fx.env
        .send_ix(cash_ix, &alice, &[&alice])
        .expect("0-fee redeem_cash should succeed even if rotated treasury ATA is missing");

    // And: Alice redeems remaining 50 shares for TOKENS underwater (0 perf fee) -> also succeeds (H-3)
    let tok_ix = fx.redeem_tokens_ix(alice.pubkey(), Some(pos_key), 50_000_000);
    fx.env
        .send_ixs(&[set_cu_limit_ix(400_000), tok_ix], &alice, &[&alice])
        .expect("0-fee redeem_tokens should succeed even if rotated treasury ATA is missing");

    assert_eq!(fx.env.token_2022_supply(&fx.share_mint), 0);
}
