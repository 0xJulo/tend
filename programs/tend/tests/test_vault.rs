mod common;

use anchor_lang::{
    prelude::{Clock, Pubkey},
    solana_program::{
        instruction::{AccountMeta, Instruction},
        program_option::COption,
        system_program,
    },
    InstructionData, ToAccountMetas,
};
use anchor_spl::token_2022::spl_token_2022::{
    self,
    extension::{
        non_transferable::NonTransferable, permanent_delegate::PermanentDelegate,
        BaseStateWithExtensions, StateWithExtensions,
    },
    state::Mint as Token2022Mint,
};
use common::{
    approved_asset_pda, assert_tend_error, config_pda, set_cu_limit_ix, share_mint_pda, spl_ata,
    token_2022_ata, vault_pda, TestEnv,
};
use solana_signer::Signer;
use tend::{
    error::TendError,
    state::{AssetWeight, Vault},
};

/// Helper to build an `IX-03: create_vault` instruction with the 12 named accounts
/// followed by 3 `remaining_accounts` per asset (`[mint, approved_asset, vault_ata]`).
fn create_vault_ix(
    creator: Pubkey,
    treasury: Pubkey,
    usdc_mint: Pubkey,
    vault_id: u64,
    weights: [u16; 4],
    asset_mints: &[Pubkey],
) -> Instruction {
    let vault = vault_pda(&creator, vault_id);
    let share_mint = share_mint_pda(&vault);

    let mut accounts = tend::accounts::CreateVault {
        creator,
        config: config_pda(),
        treasury,
        vault,
        share_mint,
        creator_shares: token_2022_ata(&creator, &share_mint),
        treasury_shares: token_2022_ata(&treasury, &share_mint),
        usdc_mint,
        token_program: anchor_spl::token::ID,
        token_2022_program: anchor_spl::token_2022::ID,
        associated_token_program: anchor_spl::associated_token::ID,
        system_program: system_program::ID,
    }
    .to_account_metas(None);

    for mint in asset_mints {
        accounts.push(AccountMeta::new_readonly(*mint, false));
        accounts.push(AccountMeta::new_readonly(approved_asset_pda(mint), false));
        accounts.push(AccountMeta::new(spl_ata(&vault, mint), false));
    }

    Instruction::new_with_bytes(
        tend::id(),
        &tend::instruction::CreateVault { vault_id, weights }.data(),
        accounts,
    )
}

#[test]
fn req_07_45_create_vault() {
    // Given: initialised platform, USDC mint, 4 approved assets, and a creator wallet
    let mut env = TestEnv::new();
    let usdc_mint = env.init_default_config();
    let mints = [
        env.create_mint(6),
        env.create_mint(8),
        env.create_mint(9),
        env.create_mint(9),
    ];
    for mint in mints {
        env.approve_asset(mint);
    }
    let creator = env.create_funded_user();
    let treasury = env.treasury.pubkey();
    let weights = [4_000, 3_000, 2_000, 1_000];
    let clock: Clock = env.svm.get_sysvar();

    // When: the creator creates vault #1 weighted 40/30/20/10
    let ix = create_vault_ix(creator.pubkey(), treasury, usdc_mint, 1, weights, &mints);
    env.send_ixs(&[set_cu_limit_ix(400_000), ix], &creator, &[&creator])
        .expect("create_vault should succeed");

    // Then: Vault records creator, mints, weights, and last_rebalance == creation time
    let vault_key = vault_pda(&creator.pubkey(), 1);
    let share_mint_key = share_mint_pda(&vault_key);
    let vault: Vault = env.fetch_account(&vault_key);

    assert_eq!(vault.authority, creator.pubkey());
    assert_eq!(vault.deposit_mint, usdc_mint);
    assert_eq!(vault.share_mint, share_mint_key);
    assert_eq!(vault.vault_id, 1);
    assert_eq!(vault.last_rebalance, clock.unix_timestamp);
    assert_eq!(
        vault.assets,
        vec![
            AssetWeight { mint: mints[0], weight_bps: 4_000 },
            AssetWeight { mint: mints[1], weight_bps: 3_000 },
            AssetWeight { mint: mints[2], weight_bps: 2_000 },
            AssetWeight { mint: mints[3], weight_bps: 1_000 },
        ]
    );

    // And: all 6 ATAs (creator_shares, treasury_shares, 4 vault asset ATAs) exist on-chain
    assert!(env.svm.get_account(&token_2022_ata(&creator.pubkey(), &share_mint_key)).is_some());
    assert!(env.svm.get_account(&token_2022_ata(&treasury, &share_mint_key)).is_some());
    for mint in mints {
        assert!(env.svm.get_account(&spl_ata(&vault_key, &mint)).is_some());
    }
}

#[test]
fn req_08_39_refuse_invalid_assets() {
    // Given: initialised platform, USDC mint, 4 approved mints, 1 unapproved mint, and 1 removed mint
    let mut env = TestEnv::new();
    let usdc_mint = env.init_default_config();
    let m0 = env.create_mint(6);
    let m1 = env.create_mint(6);
    let m2 = env.create_mint(6);
    let m3 = env.create_mint(6);
    for m in [m0, m1, m2, m3] {
        env.approve_asset(m);
    }

    let unapproved = env.create_mint(6);

    let removed = env.create_mint(6);
    env.approve_asset(removed);
    let admin = env.admin.insecure_clone();
    let remove_ix = Instruction::new_with_bytes(
        tend::id(),
        &tend::instruction::RemoveAsset {}.data(),
        tend::accounts::RemoveAsset {
            admin: admin.pubkey(),
            config: config_pda(),
            mint: removed,
            approved_asset: approved_asset_pda(&removed),
        }
        .to_account_metas(None),
    );
    env.send_ix(remove_ix, &admin, &[&admin]).unwrap();

    // C-1 / RT-07: Admin cannot approve config.usdc_mint as a basket asset
    let approve_usdc_ix = Instruction::new_with_bytes(
        tend::id(),
        &tend::instruction::ApproveAsset {}.data(),
        tend::accounts::ApproveAsset {
            admin: admin.pubkey(),
            config: config_pda(),
            mint: usdc_mint,
            price_feed: common::price_feed_pda(&usdc_mint),
            approved_asset: approved_asset_pda(&usdc_mint),
            system_program: system_program::ID,
        }
        .to_account_metas(None),
    );
    assert_tend_error(
        env.send_ix(approve_usdc_ix, &admin, &[&admin]),
        TendError::InvalidAssetAccount,
    );

    let fake_usdc = env.create_mint(6);

    let creator = env.create_funded_user();
    let treasury = env.treasury.pubkey();
    let weights = [2_500, 2_500, 2_500, 2_500];

    // When / Then: 1) Only 3 assets -> WrongAssetCount
    let ix_three = create_vault_ix(creator.pubkey(), treasury, usdc_mint, 1, weights, &[m0, m1, m2]);
    assert_tend_error(env.send_ix(ix_three, &creator, &[&creator]), TendError::WrongAssetCount);

    // When / Then: 2) Duplicate asset -> DuplicateAsset
    let ix_dup = create_vault_ix(creator.pubkey(), treasury, usdc_mint, 1, weights, &[m0, m0, m2, m3]);
    assert_tend_error(env.send_ix(ix_dup, &creator, &[&creator]), TendError::DuplicateAsset);

    // When / Then: 3) Never-approved asset -> AssetNotApproved
    let ix_unapproved = create_vault_ix(
        creator.pubkey(),
        treasury,
        usdc_mint,
        1,
        weights,
        &[m0, m1, m2, unapproved],
    );
    assert_tend_error(
        env.send_ix(ix_unapproved, &creator, &[&creator]),
        TendError::AssetNotApproved,
    );

    // When / Then: 4) Removed asset (REQ-39) -> AssetNotApproved
    let ix_removed = create_vault_ix(
        creator.pubkey(),
        treasury,
        usdc_mint,
        1,
        weights,
        &[m0, m1, m2, removed],
    );
    assert_tend_error(
        env.send_ix(ix_removed, &creator, &[&creator]),
        TendError::AssetNotApproved,
    );

    // When / Then: 5) USDC itself as a vault asset (RT-07) -> AssetNotApproved
    let ix_usdc = create_vault_ix(
        creator.pubkey(),
        treasury,
        usdc_mint,
        1,
        weights,
        &[m0, m1, m2, usdc_mint],
    );
    assert_tend_error(
        env.send_ix(ix_usdc, &creator, &[&creator]),
        TendError::AssetNotApproved,
    );

    // When / Then: 6) Fake / attacker usdc_mint (C-1) -> InvalidAssetAccount
    let ix_fake_usdc = create_vault_ix(
        creator.pubkey(),
        treasury,
        fake_usdc,
        1,
        weights,
        &[m0, m1, m2, m3],
    );
    assert_tend_error(
        env.send_ix(ix_fake_usdc, &creator, &[&creator]),
        TendError::InvalidAssetAccount,
    );

    // Then: no vault was created
    assert!(env.svm.get_account(&vault_pda(&creator.pubkey(), 1)).is_none());
}

#[test]
fn req_09_refuse_invalid_weights() {
    // Given: initialised platform, USDC mint, 4 approved mints, and a creator
    let mut env = TestEnv::new();
    let usdc_mint = env.init_default_config();
    let mints = [
        env.create_mint(6),
        env.create_mint(6),
        env.create_mint(6),
        env.create_mint(6),
    ];
    for mint in mints {
        env.approve_asset(mint);
    }
    let creator = env.create_funded_user();
    let treasury = env.treasury.pubkey();

    // When / Then: 1) Sum < 100% (99.99%) -> InvalidWeights
    let ix_low = create_vault_ix(
        creator.pubkey(),
        treasury,
        usdc_mint,
        1,
        [4_000, 3_000, 2_000, 999],
        &mints,
    );
    assert_tend_error(env.send_ix(ix_low, &creator, &[&creator]), TendError::InvalidWeights);

    // When / Then: 2) Sum > 100% (100.01%) -> InvalidWeights
    let ix_high = create_vault_ix(
        creator.pubkey(),
        treasury,
        usdc_mint,
        1,
        [4_000, 3_000, 2_000, 1_001],
        &mints,
    );
    assert_tend_error(env.send_ix(ix_high, &creator, &[&creator]), TendError::InvalidWeights);

    // When / Then: 3) Contains a zero weight -> InvalidWeights
    let ix_zero = create_vault_ix(
        creator.pubkey(),
        treasury,
        usdc_mint,
        1,
        [4_000, 3_000, 3_000, 0],
        &mints,
    );
    assert_tend_error(env.send_ix(ix_zero, &creator, &[&creator]), TendError::InvalidWeights);

    // Then: no vault was created
    assert!(env.svm.get_account(&vault_pda(&creator.pubkey(), 1)).is_none());
}

#[test]
fn req_48_share_mint_extensions_and_non_transferable() {
    // Given: a newly created Creator 4 vault
    let mut env = TestEnv::new();
    let usdc_mint = env.init_default_config();
    let mints = [
        env.create_mint(6),
        env.create_mint(6),
        env.create_mint(6),
        env.create_mint(6),
    ];
    for mint in mints {
        env.approve_asset(mint);
    }
    let creator = env.create_funded_user();
    let treasury = env.treasury.pubkey();

    let ix = create_vault_ix(
        creator.pubkey(),
        treasury,
        usdc_mint,
        1,
        [2_500, 2_500, 2_500, 2_500],
        &mints,
    );
    env.send_ixs(&[set_cu_limit_ix(400_000), ix], &creator, &[&creator])
        .unwrap();

    let vault_key = vault_pda(&creator.pubkey(), 1);
    let share_mint_key = share_mint_pda(&vault_key);

    // Then: share_mint is a 6-decimal Token-2022 mint with NonTransferable & PermanentDelegate(vault)
    let mint_account = env.svm.get_account(&share_mint_key).unwrap();
    assert_eq!(mint_account.owner, anchor_spl::token_2022::ID);

    let unpacked = StateWithExtensions::<Token2022Mint>::unpack(&mint_account.data).unwrap();
    assert_eq!(unpacked.base.decimals, 6);
    assert_eq!(unpacked.base.mint_authority, COption::Some(vault_key));
    assert_eq!(unpacked.base.freeze_authority, COption::None);

    // Extension 1: NonTransferable is enabled
    unpacked
        .get_extension::<NonTransferable>()
        .expect("share_mint must have NonTransferable extension");

    // Extension 2: PermanentDelegate is set to the vault PDA
    let perm_delegate = unpacked
        .get_extension::<PermanentDelegate>()
        .expect("share_mint must have PermanentDelegate extension");
    assert_eq!(Option::<Pubkey>::from(perm_delegate.delegate), Some(vault_key));

    // When: creator attempts to transfer shares to treasury via Token-2022
    let creator_shares = token_2022_ata(&creator.pubkey(), &share_mint_key);
    let treasury_shares = token_2022_ata(&treasury, &share_mint_key);
    let transfer_ix = spl_token_2022::instruction::transfer_checked(
        &anchor_spl::token_2022::ID,
        &creator_shares,
        &share_mint_key,
        &treasury_shares,
        &creator.pubkey(),
        &[],
        0,
        6,
    )
    .unwrap();
    let res = env.send_ix(transfer_ix, &creator, &[&creator]);

    // Then: Token-2022 refuses the transfer because shares are NonTransferable (error 0x25)
    assert!(res.is_err());
    let logs = res.unwrap_err().meta.logs.join("\n").to_lowercase();
    assert!(
        logs.contains("transfer is disabled for this mint"),
        "Expected NonTransferable error in Token-2022 logs, got:\n{logs}"
    );
}

#[test]
fn oq2_create_vault_when_creator_is_treasury() {
    // Given: the treasury wallet itself acts as the vault creator (creator_shares == treasury_shares)
    let mut env = TestEnv::new();
    let usdc_mint = env.init_default_config();
    let mints = [
        env.create_mint(6),
        env.create_mint(6),
        env.create_mint(6),
        env.create_mint(6),
    ];
    for mint in mints {
        env.approve_asset(mint);
    }
    let treasury = env.treasury.insecure_clone();

    // When: treasury creates a vault (overlapping mutable creator_shares & treasury_shares)
    let ix = create_vault_ix(
        treasury.pubkey(),
        treasury.pubkey(),
        usdc_mint,
        42,
        [2_500, 2_500, 2_500, 2_500],
        &mints,
    );
    env.send_ixs(&[set_cu_limit_ix(400_000), ix], &treasury, &[&treasury])
        .expect("create_vault should succeed when creator == treasury (dup + create_idempotent)");

    // Then: vault and single shared Token-2022 share ATA exist cleanly
    let vault_key = vault_pda(&treasury.pubkey(), 42);
    let share_mint_key = share_mint_pda(&vault_key);
    let vault: Vault = env.fetch_account(&vault_key);
    assert_eq!(vault.authority, treasury.pubkey());
    assert!(env
        .svm
        .get_account(&token_2022_ata(&treasury.pubkey(), &share_mint_key))
        .is_some());
}

#[test]
fn m3_create_vault_succeeds_despite_prefunded_share_mint_and_precreated_ata() {
    let mut env = TestEnv::new();
    let usdc_mint = env.init_default_config();
    let mints = [
        env.create_mint(6),
        env.create_mint(6),
        env.create_mint(6),
        env.create_mint(6),
    ];
    for mint in mints {
        env.approve_asset(mint);
    }
    let creator = env.create_funded_user();
    let treasury = env.treasury.pubkey();

    // Griefing attempt: pre-fund the future share_mint PDA with 0.001 SOL AND pre-create vault_ata_0
    let future_vault = vault_pda(&creator.pubkey(), 7);
    let future_share_mint = share_mint_pda(&future_vault);
    env.svm.airdrop(&future_share_mint, 1_000_000).unwrap();
    env.create_spl_ata(&future_vault, &mints[0]);

    // When: creator calls create_vault for vault_id 7
    let ix = create_vault_ix(
        creator.pubkey(),
        treasury,
        usdc_mint,
        7,
        [2_500, 2_500, 2_500, 2_500],
        &mints,
    );
    env.send_ixs(&[set_cu_limit_ix(400_000), ix], &creator, &[&creator])
        .expect("create_vault should resist pre-funding and pre-created ATA griefing (M-3)");

    let vault: Vault = env.fetch_account(&future_vault);
    assert_eq!(vault.authority, creator.pubkey());
    assert_eq!(vault.vault_id, 7);
}
