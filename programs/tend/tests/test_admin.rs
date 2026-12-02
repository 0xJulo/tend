mod common;

use anchor_lang::{
    prelude::Pubkey,
    solana_program::{instruction::Instruction, system_program},
    InstructionData, ToAccountMetas,
};
use common::{approved_asset_pda, assert_tend_error, config_pda, price_feed_pda, TestEnv};
use solana_signer::Signer;
use tend::{
    error::TendError,
    state::{ApprovedAsset, Config, MockPrice},
};

/// Helper to build an `IX-01: initialize_config` instruction cleanly.
fn initialize_config_ix(
    admin: Pubkey,
    usdc_mint: Pubkey,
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
            usdc_mint,
            config: config_pda(),
            system_program: system_program::ID,
        }
        .to_account_metas(None),
    )
}

#[test]
fn req_01_initialize_config() {
    // Given: an uninitialised platform with a funded admin, treasury wallet, and 6-decimal USDC mint
    let mut env = TestEnv::new();
    let admin = env.admin.insecure_clone();
    let usdc_mint = env.create_mint(6);

    // When: the admin initialises Config with a 60s cooldown, treasury, USDC mint, and fee rates
    let ix = initialize_config_ix(
        admin.pubkey(),
        usdc_mint,
        60,
        env.treasury.pubkey(),
        50,
        1_000,
        2_000,
    );
    env.send_ix(ix, &admin, &[&admin])
        .expect("initialize_config should succeed");

    // Then: all settings are recorded accurately on the Config PDA
    let config: Config = env.fetch_account(&config_pda());
    assert_eq!(config.admin, admin.pubkey());
    assert_eq!(config.cooldown, 60);
    assert_eq!(config.treasury, env.treasury.pubkey());
    assert_eq!(config.usdc_mint, usdc_mint);
    assert_eq!(config.deposit_fee_bps, 50);
    assert_eq!(config.performance_fee_bps, 1_000);
    assert_eq!(config.treasury_perf_share_bps, 2_000);
}

#[test]
fn req_02_refuse_double_initialize() {
    // Given: an already-initialised platform (cooldown = 60) and a second wallet
    let mut env = TestEnv::new();
    let usdc_mint = env.init_default_config();
    let admin = env.admin.insecure_clone();
    let attacker = env.create_funded_user();

    // When: either the admin or another wallet tries to initialise again
    let ix_admin =
        initialize_config_ix(admin.pubkey(), usdc_mint, 999, attacker.pubkey(), 0, 0, 0);
    let res_admin = env.send_ix(ix_admin, &admin, &[&admin]);

    let ix_attacker =
        initialize_config_ix(attacker.pubkey(), usdc_mint, 999, attacker.pubkey(), 0, 0, 0);
    let res_attacker = env.send_ix(ix_attacker, &attacker, &[&attacker]);

    // Then: both attempts are refused and the original Config settings are unchanged
    assert!(res_admin.is_err());
    assert!(res_attacker.is_err());

    let config: Config = env.fetch_account(&config_pda());
    assert_eq!(config.admin, admin.pubkey());
    assert_eq!(config.cooldown, 60);
    assert_eq!(config.treasury, env.treasury.pubkey());
}

#[test]
fn req_47_initialize_refuses_invalid_fees_and_cooldown() {
    // Given: an uninitialised platform
    let mut env = TestEnv::new();
    let admin = env.admin.insecure_clone();
    let treasury = env.treasury.pubkey();
    let usdc_mint = env.create_mint(6);
    let bad_usdc_decimals = env.create_mint(9);

    // When / Then: each fee rate above its safety cap fails with InvalidFeeConfig
    let bad_deposit =
        initialize_config_ix(admin.pubkey(), usdc_mint, 60, treasury, 1_001, 1_000, 2_000);
    assert_tend_error(
        env.send_ix(bad_deposit, &admin, &[&admin]),
        TendError::InvalidFeeConfig,
    );

    let bad_perf =
        initialize_config_ix(admin.pubkey(), usdc_mint, 60, treasury, 50, 5_001, 2_000);
    assert_tend_error(
        env.send_ix(bad_perf, &admin, &[&admin]),
        TendError::InvalidFeeConfig,
    );

    let bad_split =
        initialize_config_ix(admin.pubkey(), usdc_mint, 60, treasury, 50, 1_000, 10_001);
    assert_tend_error(
        env.send_ix(bad_split, &admin, &[&admin]),
        TendError::InvalidFeeConfig,
    );

    // When / Then: a negative cooldown fails with InvalidCooldown
    let bad_cooldown =
        initialize_config_ix(admin.pubkey(), usdc_mint, -1, treasury, 50, 1_000, 2_000);
    assert_tend_error(
        env.send_ix(bad_cooldown, &admin, &[&admin]),
        TendError::InvalidCooldown,
    );

    // When / Then: a non-6-decimal USDC mint fails with InvalidAssetAccount (C-1)
    let bad_usdc =
        initialize_config_ix(admin.pubkey(), bad_usdc_decimals, 60, treasury, 50, 1_000, 2_000);
    assert_tend_error(
        env.send_ix(bad_usdc, &admin, &[&admin]),
        TendError::InvalidAssetAccount,
    );

    // Then: no Config account was created
    assert!(env.svm.get_account(&config_pda()).is_none());
}

/// Helper to build an `IX-02: approve_asset` instruction cleanly.
fn approve_asset_ix(admin: Pubkey, mint: Pubkey) -> Instruction {
    Instruction::new_with_bytes(
        tend::id(),
        &tend::instruction::ApproveAsset {}.data(),
        tend::accounts::ApproveAsset {
            admin,
            config: config_pda(),
            mint,
            price_feed: price_feed_pda(&mint),
            approved_asset: approved_asset_pda(&mint),
            system_program: system_program::ID,
        }
        .to_account_metas(None),
    )
}

#[test]
fn req_03_approve_asset() {
    // Given: an initialised platform and a 9-decimal SPL token mint
    let mut env = TestEnv::new();
    env.init_default_config();
    let admin = env.admin.insecure_clone();
    let mint = env.create_mint(9);

    // When: the admin approves the asset
    let ix = approve_asset_ix(admin.pubkey(), mint);
    env.send_ix(ix, &admin, &[&admin])
        .expect("approve_asset should succeed");

    // Then: ApprovedAsset records the mint, price feed, copied decimals, and active = true
    let asset: ApprovedAsset = env.fetch_account(&approved_asset_pda(&mint));
    assert_eq!(asset.mint, mint);
    assert_eq!(asset.price_feed, price_feed_pda(&mint));
    assert_eq!(asset.decimals, 9);
    assert!(asset.active);
}

#[test]
fn req_04_approve_asset_refuses_non_admin() {
    // Given: an initialised platform, a mint, and a non-admin wallet
    let mut env = TestEnv::new();
    env.init_default_config();
    let mint = env.create_mint(6);
    let attacker = env.create_funded_user();

    // When: the non-admin tries to approve the asset
    let ix = approve_asset_ix(attacker.pubkey(), mint);
    let res = env.send_ix(ix, &attacker, &[&attacker]);

    // Then: refused with NotAdmin and no ApprovedAsset account exists
    assert_tend_error(res, TendError::NotAdmin);
    assert!(env.svm.get_account(&approved_asset_pda(&mint)).is_none());
}

#[test]
fn req_05_refuse_double_approve_asset() {
    // Given: an asset that is already approved
    let mut env = TestEnv::new();
    env.init_default_config();
    let admin = env.admin.insecure_clone();
    let mint = env.create_mint(6);
    env.send_ix(approve_asset_ix(admin.pubkey(), mint), &admin, &[&admin])
        .unwrap();

    // When: the admin tries to approve the exact same mint again
    let res = env.send_ix(approve_asset_ix(admin.pubkey(), mint), &admin, &[&admin]);

    // Then: refused by Anchor's init and the existing ApprovedAsset is unchanged
    assert!(res.is_err());
    let asset: ApprovedAsset = env.fetch_account(&approved_asset_pda(&mint));
    assert_eq!(asset.price_feed, price_feed_pda(&mint));
    assert!(asset.active);
}

/// Helper to build an `IX-08: set_price` instruction cleanly.
fn set_price_ix(admin: Pubkey, mint: Pubkey, price: u64) -> Instruction {
    Instruction::new_with_bytes(
        tend::id(),
        &tend::instruction::SetPrice { price }.data(),
        tend::accounts::SetPrice {
            admin,
            config: config_pda(),
            mint,
            price_feed: price_feed_pda(&mint),
            system_program: system_program::ID,
        }
        .to_account_metas(None),
    )
}

#[test]
fn req_37_set_and_update_price() {
    // Given: an initialised platform and a token mint
    let mut env = TestEnv::new();
    env.init_default_config();
    let admin = env.admin.insecure_clone();
    let mint = env.create_mint(9);

    // When: admin sets initial price to 2 USDC, then updates it to 3 USDC
    env.send_ix(set_price_ix(admin.pubkey(), mint, 2_000_000), &admin, &[&admin])
        .expect("initial set_price should succeed");
    let feed: MockPrice = env.fetch_account(&price_feed_pda(&mint));
    assert_eq!(feed.mint, mint);
    assert_eq!(feed.price, 2_000_000);

    env.send_ix(set_price_ix(admin.pubkey(), mint, 3_000_000), &admin, &[&admin])
        .expect("updating set_price should succeed");

    // Then: MockPrice records the updated 3 USDC price
    let updated: MockPrice = env.fetch_account(&price_feed_pda(&mint));
    assert_eq!(updated.price, 3_000_000);
}

#[test]
fn req_06_set_price_refuses_non_admin() {
    // Given: an asset priced at 2 USDC and a non-admin wallet
    let mut env = TestEnv::new();
    env.init_default_config();
    let admin = env.admin.insecure_clone();
    let mint = env.create_mint(9);
    env.send_ix(set_price_ix(admin.pubkey(), mint, 2_000_000), &admin, &[&admin])
        .unwrap();
    let attacker = env.create_funded_user();

    // When: the non-admin tries to change the price to 9 USDC
    let res = env.send_ix(
        set_price_ix(attacker.pubkey(), mint, 9_000_000),
        &attacker,
        &[&attacker],
    );

    // Then: refused with NotAdmin and price remains 2 USDC
    assert_tend_error(res, TendError::NotAdmin);
    let feed: MockPrice = env.fetch_account(&price_feed_pda(&mint));
    assert_eq!(feed.price, 2_000_000);
}

#[test]
fn req_38_set_price_refuses_zero() {
    // Given: an asset priced at 2 USDC
    let mut env = TestEnv::new();
    env.init_default_config();
    let admin = env.admin.insecure_clone();
    let mint = env.create_mint(9);
    env.send_ix(set_price_ix(admin.pubkey(), mint, 2_000_000), &admin, &[&admin])
        .unwrap();

    // When: the admin tries to set the price to 0
    let res = env.send_ix(set_price_ix(admin.pubkey(), mint, 0), &admin, &[&admin]);

    // Then: refused with ZeroPrice and price remains 2 USDC
    assert_tend_error(res, TendError::ZeroPrice);
    let feed: MockPrice = env.fetch_account(&price_feed_pda(&mint));
    assert_eq!(feed.price, 2_000_000);
}

/// Helper to build an `IX-09: remove_asset` instruction cleanly.
fn remove_asset_ix(admin: Pubkey, mint: Pubkey) -> Instruction {
    Instruction::new_with_bytes(
        tend::id(),
        &tend::instruction::RemoveAsset {}.data(),
        tend::accounts::RemoveAsset {
            admin,
            config: config_pda(),
            mint,
            approved_asset: approved_asset_pda(&mint),
        }
        .to_account_metas(None),
    )
}

#[test]
fn req_39_remove_asset() {
    // Given: an approved asset
    let mut env = TestEnv::new();
    env.init_default_config();
    let admin = env.admin.insecure_clone();
    let mint = env.create_mint(9);
    env.send_ix(approve_asset_ix(admin.pubkey(), mint), &admin, &[&admin])
        .unwrap();

    // When: the admin removes the asset
    env.send_ix(remove_asset_ix(admin.pubkey(), mint), &admin, &[&admin])
        .expect("remove_asset should succeed");

    // Then: active flips to false while mint/price_feed/decimals stay intact for existing vaults
    let asset: ApprovedAsset = env.fetch_account(&approved_asset_pda(&mint));
    assert!(!asset.active);
    assert_eq!(asset.mint, mint);
    assert_eq!(asset.decimals, 9);
}

#[test]
fn req_40_remove_asset_refuses_non_admin() {
    // Given: an approved asset and a non-admin wallet
    let mut env = TestEnv::new();
    env.init_default_config();
    let admin = env.admin.insecure_clone();
    let mint = env.create_mint(6);
    env.send_ix(approve_asset_ix(admin.pubkey(), mint), &admin, &[&admin])
        .unwrap();
    let attacker = env.create_funded_user();

    // When: the non-admin tries to remove the asset
    let res = env.send_ix(remove_asset_ix(attacker.pubkey(), mint), &attacker, &[&attacker]);

    // Then: refused with NotAdmin and asset stays active
    assert_tend_error(res, TendError::NotAdmin);
    let asset: ApprovedAsset = env.fetch_account(&approved_asset_pda(&mint));
    assert!(asset.active);
}

#[test]
fn req_41_remove_asset_refuses_unapproved_or_already_removed() {
    // Given: one unapproved mint and one approved mint
    let mut env = TestEnv::new();
    env.init_default_config();
    let admin = env.admin.insecure_clone();
    let unapproved_mint = env.create_mint(6);
    let approved_mint = env.create_mint(6);
    env.send_ix(
        approve_asset_ix(admin.pubkey(), approved_mint),
        &admin,
        &[&admin],
    )
    .unwrap();

    // When / Then: removing a never-approved mint fails (PDA doesn't exist)
    let res_unapproved = env.send_ix(
        remove_asset_ix(admin.pubkey(), unapproved_mint),
        &admin,
        &[&admin],
    );
    assert!(res_unapproved.is_err());

    // When / Then: removing an approved mint succeeds once, then a second removal fails with AssetNotApproved
    env.send_ix(
        remove_asset_ix(admin.pubkey(), approved_mint),
        &admin,
        &[&admin],
    )
    .unwrap();
    let res_second = env.send_ix(
        remove_asset_ix(admin.pubkey(), approved_mint),
        &admin,
        &[&admin],
    );
    assert_tend_error(res_second, TendError::AssetNotApproved);
}

/// Helper to build an `IX-10: update_config` instruction cleanly.
fn update_config_ix(
    admin: Pubkey,
    new_admin: Option<Pubkey>,
    new_cooldown: Option<i64>,
    new_treasury: Option<Pubkey>,
    new_deposit_fee_bps: Option<u16>,
    new_performance_fee_bps: Option<u16>,
    new_treasury_perf_share_bps: Option<u16>,
) -> Instruction {
    Instruction::new_with_bytes(
        tend::id(),
        &tend::instruction::UpdateConfig {
            new_admin,
            new_cooldown,
            new_treasury,
            new_deposit_fee_bps,
            new_performance_fee_bps,
            new_treasury_perf_share_bps,
        }
        .data(),
        tend::accounts::UpdateConfig {
            admin,
            config: config_pda(),
        }
        .to_account_metas(None),
    )
}

#[test]
fn req_42_update_cooldown() {
    // Given: an initialised platform with a 60s cooldown
    let mut env = TestEnv::new();
    env.init_default_config();
    let admin = env.admin.insecure_clone();

    // When: the admin updates only the cooldown to 120s
    let ix = update_config_ix(admin.pubkey(), None, Some(120), None, None, None, None);
    env.send_ix(ix, &admin, &[&admin])
        .expect("update_config should succeed");

    // Then: cooldown is 120s and all other fields remain untouched
    let config: Config = env.fetch_account(&config_pda());
    assert_eq!(config.cooldown, 120);
    assert_eq!(config.admin, admin.pubkey());
    assert_eq!(config.deposit_fee_bps, 50);
    assert_eq!(config.performance_fee_bps, 1_000);
    assert_eq!(config.treasury_perf_share_bps, 2_000);
}

#[test]
fn req_43_transfer_admin_role() {
    // Given: admin A and another funded wallet B
    let mut env = TestEnv::new();
    env.init_default_config();
    let admin_a = env.admin.insecure_clone();
    let admin_b = env.create_funded_user();
    let mint = env.create_mint(6);

    // When: admin A hands the admin role to wallet B
    let ix = update_config_ix(
        admin_a.pubkey(),
        Some(admin_b.pubkey()),
        None,
        None,
        None,
        None,
        None,
    );
    env.send_ix(ix, &admin_a, &[&admin_a])
        .expect("admin transfer should succeed");

    // Then: B is recorded as admin, A is refused on approve_asset, and B succeeds
    let config: Config = env.fetch_account(&config_pda());
    assert_eq!(config.admin, admin_b.pubkey());

    let res_a = env.send_ix(approve_asset_ix(admin_a.pubkey(), mint), &admin_a, &[&admin_a]);
    assert_tend_error(res_a, TendError::NotAdmin);

    env.send_ix(approve_asset_ix(admin_b.pubkey(), mint), &admin_b, &[&admin_b])
        .expect("new admin B should be able to approve assets");
}

#[test]
fn req_44_update_config_refuses_non_admin() {
    // Given: an initialised platform (cooldown = 60) and a non-admin wallet
    let mut env = TestEnv::new();
    env.init_default_config();
    let attacker = env.create_funded_user();

    // When: the non-admin tries to change the cooldown
    let ix = update_config_ix(attacker.pubkey(), None, Some(300), None, None, None, None);
    let res = env.send_ix(ix, &attacker, &[&attacker]);

    // Then: refused with NotAdmin and cooldown remains 60
    assert_tend_error(res, TendError::NotAdmin);
    let config: Config = env.fetch_account(&config_pda());
    assert_eq!(config.cooldown, 60);
}

#[test]
fn req_56_update_treasury_and_fees() {
    // Given: an initialised platform and a new treasury wallet
    let mut env = TestEnv::new();
    env.init_default_config();
    let admin = env.admin.insecure_clone();
    let new_treasury = env.create_funded_user();

    // When: the admin updates treasury and all three fee rates
    let ix = update_config_ix(
        admin.pubkey(),
        None,
        None,
        Some(new_treasury.pubkey()),
        Some(25),
        Some(1_500),
        Some(3_000),
    );
    env.send_ix(ix, &admin, &[&admin])
        .expect("updating treasury and fees should succeed");

    // Then: all four updated values are recorded on Config
    let config: Config = env.fetch_account(&config_pda());
    assert_eq!(config.treasury, new_treasury.pubkey());
    assert_eq!(config.deposit_fee_bps, 25);
    assert_eq!(config.performance_fee_bps, 1_500);
    assert_eq!(config.treasury_perf_share_bps, 3_000);
}

#[test]
fn req_47_update_config_refuses_invalid_fees_and_cooldown() {
    // Given: an initialised platform with default settings
    let mut env = TestEnv::new();
    env.init_default_config();
    let admin = env.admin.insecure_clone();

    // When / Then: each fee rate above its cap fails with InvalidFeeConfig
    let bad_deposit = update_config_ix(admin.pubkey(), None, None, None, Some(1_001), None, None);
    assert_tend_error(
        env.send_ix(bad_deposit, &admin, &[&admin]),
        TendError::InvalidFeeConfig,
    );

    let bad_perf = update_config_ix(admin.pubkey(), None, None, None, None, Some(5_001), None);
    assert_tend_error(
        env.send_ix(bad_perf, &admin, &[&admin]),
        TendError::InvalidFeeConfig,
    );

    let bad_split = update_config_ix(admin.pubkey(), None, None, None, None, None, Some(10_001));
    assert_tend_error(
        env.send_ix(bad_split, &admin, &[&admin]),
        TendError::InvalidFeeConfig,
    );

    // When / Then: negative cooldown fails with InvalidCooldown
    let bad_cooldown = update_config_ix(admin.pubkey(), None, Some(-5), None, None, None, None);
    assert_tend_error(
        env.send_ix(bad_cooldown, &admin, &[&admin]),
        TendError::InvalidCooldown,
    );

    // Then: existing Config values are completely unchanged
    let config: Config = env.fetch_account(&config_pda());
    assert_eq!(config.cooldown, 60);
    assert_eq!(config.deposit_fee_bps, 50);
    assert_eq!(config.performance_fee_bps, 1_000);
    assert_eq!(config.treasury_perf_share_bps, 2_000);
}

#[test]
fn m4_rt01_rt02_refuse_zero_address_reserve_treasury_and_high_decimals() {
    // 1. initialize_config rejects Pubkey::default() and reserve_pda() as treasury (M-4 / RT-01)
    let mut env = TestEnv::new();
    let admin = env.admin.insecure_clone();
    let usdc_mint = env.create_mint(6);
    let reserve = common::reserve_pda();

    assert_tend_error(
        env.send_ix(
            initialize_config_ix(admin.pubkey(), usdc_mint, 60, Pubkey::default(), 50, 1_000, 2_000),
            &admin,
            &[&admin],
        ),
        TendError::InvalidTreasuryAccount,
    );
    assert_tend_error(
        env.send_ix(
            initialize_config_ix(admin.pubkey(), usdc_mint, 60, reserve, 50, 1_000, 2_000),
            &admin,
            &[&admin],
        ),
        TendError::InvalidTreasuryAccount,
    );

    // 2. update_config rejects Pubkey::default() for admin/treasury and reserve_pda() for treasury
    env.init_default_config();
    assert_tend_error(
        env.send_ix(
            update_config_ix(admin.pubkey(), Some(Pubkey::default()), None, None, None, None, None),
            &admin,
            &[&admin],
        ),
        TendError::NotAdmin,
    );
    assert_tend_error(
        env.send_ix(
            update_config_ix(admin.pubkey(), None, None, Some(Pubkey::default()), None, None, None),
            &admin,
            &[&admin],
        ),
        TendError::InvalidTreasuryAccount,
    );
    assert_tend_error(
        env.send_ix(
            update_config_ix(admin.pubkey(), None, None, Some(reserve), None, None, None),
            &admin,
            &[&admin],
        ),
        TendError::InvalidTreasuryAccount,
    );

    // 3. approve_asset rejects mints with decimals > MAX_ASSET_DECIMALS (12) (M-4 / RT-02)
    let bad_decimals_mint = env.create_mint(13);
    assert_tend_error(
        env.send_ix(approve_asset_ix(admin.pubkey(), bad_decimals_mint), &admin, &[&admin]),
        TendError::InvalidAssetAccount,
    );
    let ok_12_mint = env.create_mint(12);
    env.send_ix(approve_asset_ix(admin.pubkey(), ok_12_mint), &admin, &[&admin])
        .expect("12-decimal asset should be allowed");
}
