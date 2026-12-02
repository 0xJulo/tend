#![allow(dead_code)]

use anchor_lang::{
    prelude::{Clock, Pubkey},
    solana_program::{
        instruction::{AccountMeta, Instruction},
        program_pack::Pack,
        system_program,
    },
    AccountDeserialize, InstructionData, ToAccountMetas,
};
use anchor_spl::{
    associated_token::{
        get_associated_token_address_with_program_id,
        spl_associated_token_account::instruction::create_associated_token_account_idempotent,
    },
    token::spl_token,
    token_2022::spl_token_2022::{
        extension::StateWithExtensions,
        state::{Account as Token2022Account, Mint as Token2022Mint},
    },
};
use litesvm::{types::TransactionResult, LiteSVM};
use solana_keypair::Keypair;
use solana_message::{Message, VersionedMessage};
use solana_signer::Signer;
use solana_transaction::versioned::VersionedTransaction;
use tend::{
    constants::{
        ASSET_SEED, CONFIG_SEED, POSITION_SEED, PRICE_SEED, RESERVE_SEED, SHARES_SEED, VAULT_SEED,
    },
    error::TendError,
};

pub const LAMPORTS_PER_SOL: u64 = 1_000_000_000;

/// Shared LiteSVM test environment. Each test gets a fresh, isolated runtime
/// with `tend.so` loaded and funded `admin` + `treasury` wallets.
pub struct TestEnv {
    pub svm: LiteSVM,
    pub admin: Keypair,
    pub treasury: Keypair,
}

impl TestEnv {
    /// Boot a fresh LiteSVM instance, load the compiled `tend` program,
    /// and fund default `admin` and `treasury` keypairs.
    pub fn new() -> Self {
        let mut svm = LiteSVM::new();
        let program_bytes = include_bytes!(concat!(
            env!("CARGO_TARGET_TMPDIR"),
            "/../deploy/tend.so"
        ));
        svm.add_program(tend::id(), program_bytes).unwrap();

        let admin = Keypair::new();
        let treasury = Keypair::new();
        svm.airdrop(&admin.pubkey(), 10 * LAMPORTS_PER_SOL).unwrap();
        svm.airdrop(&treasury.pubkey(), 10 * LAMPORTS_PER_SOL).unwrap();

        Self {
            svm,
            admin,
            treasury,
        }
    }

    /// Create a fresh random wallet funded with 10 SOL (handy for non-admin / investor tests).
    pub fn create_funded_user(&mut self) -> Keypair {
        let user = Keypair::new();
        self.svm
            .airdrop(&user.pubkey(), 10 * LAMPORTS_PER_SOL)
            .unwrap();
        user
    }

    /// Sign and send one or more instructions in a single transaction, then expire the
    /// blockhash so repeated identical calls aren't rejected as duplicate transactions.
    pub fn send_ixs(
        &mut self,
        ixs: &[Instruction],
        payer: &Keypair,
        signers: &[&Keypair],
    ) -> TransactionResult {
        let blockhash = self.svm.latest_blockhash();
        let msg = Message::new_with_blockhash(ixs, Some(&payer.pubkey()), &blockhash);
        let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
        let res = self.svm.send_transaction(tx);
        self.svm.expire_blockhash();
        res
    }

    /// Convenience wrapper around `send_ixs` for a single instruction.
    pub fn send_ix(
        &mut self,
        ix: Instruction,
        payer: &Keypair,
        signers: &[&Keypair],
    ) -> TransactionResult {
        self.send_ixs(&[ix], payer, signers)
    }

    /// Create a real SPL Token mint in LiteSVM with the given decimals (`admin` is mint authority).
    pub fn create_mint(&mut self, decimals: u8) -> Pubkey {
        let mint = Keypair::new();
        let space = spl_token::state::Mint::LEN;
        let rent = self.svm.minimum_balance_for_rent_exemption(space);

        // SystemProgram::CreateAccount instruction data: [0u32, lamports: u64, space: u64, owner: Pubkey]
        let mut create_data = Vec::with_capacity(52);
        create_data.extend_from_slice(&0u32.to_le_bytes());
        create_data.extend_from_slice(&rent.to_le_bytes());
        create_data.extend_from_slice(&(space as u64).to_le_bytes());
        create_data.extend_from_slice(anchor_spl::token::ID.as_ref());

        let create_ix = Instruction::new_with_bytes(
            system_program::ID,
            &create_data,
            vec![
                AccountMeta::new(self.admin.pubkey(), true),
                AccountMeta::new(mint.pubkey(), true),
            ],
        );

        let init_mint_ix = spl_token::instruction::initialize_mint2(
            &anchor_spl::token::ID,
            &mint.pubkey(),
            &self.admin.pubkey(),
            None,
            decimals,
        )
        .unwrap();

        let admin = self.admin.insecure_clone();
        self.send_ixs(&[create_ix, init_mint_ix], &admin, &[&admin, &mint])
            .expect("create_mint should succeed");

        mint.pubkey()
    }

    /// Initialize `Config` with a newly created 6-decimal test USDC mint and standard defaults:
    /// cooldown = 60s, deposit_fee = 50 bps (0.50%), perf_fee = 1000 bps (10%), treasury_split = 2000 bps (20%).
    pub fn init_default_config(&mut self) -> Pubkey {
        let usdc_mint = self.create_mint(6);
        let ix = Instruction::new_with_bytes(
            tend::id(),
            &tend::instruction::InitializeConfig {
                cooldown: 60,
                treasury: self.treasury.pubkey(),
                deposit_fee_bps: 50,
                performance_fee_bps: 1_000,
                treasury_perf_share_bps: 2_000,
            }
            .data(),
            tend::accounts::InitializeConfig {
                admin: self.admin.pubkey(),
                usdc_mint,
                config: config_pda(),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        let admin = self.admin.insecure_clone();
        self.send_ix(ix, &admin, &[&admin])
            .expect("init_default_config should succeed");
        usdc_mint
    }

    /// Approve an SPL mint via `IX-02` as `self.admin`.
    pub fn approve_asset(&mut self, mint: Pubkey) {
        let admin = self.admin.insecure_clone();
        let ix = Instruction::new_with_bytes(
            tend::id(),
            &tend::instruction::ApproveAsset {}.data(),
            tend::accounts::ApproveAsset {
                admin: admin.pubkey(),
                config: config_pda(),
                mint,
                price_feed: price_feed_pda(&mint),
                approved_asset: approved_asset_pda(&mint),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        self.send_ix(ix, &admin, &[&admin])
            .expect("approve_asset should succeed");
    }

    /// Fetch an on-chain account from LiteSVM and deserialize it into an Anchor struct.
    pub fn fetch_account<T: AccountDeserialize>(&self, pubkey: &Pubkey) -> T {
        let account = self
            .svm
            .get_account(pubkey)
            .unwrap_or_else(|| panic!("Account {pubkey} not found"));
        let mut data: &[u8] = &account.data;
        T::try_deserialize(&mut data)
            .unwrap_or_else(|e| panic!("Failed to deserialize account {pubkey}: {e}"))
    }

    /// Create an SPL Token ATA for `owner` and `mint` (idempotent; safe for PDAs like `reserve`).
    pub fn create_spl_ata(&mut self, owner: &Pubkey, mint: &Pubkey) -> Pubkey {
        let admin = self.admin.insecure_clone();
        let ix = create_associated_token_account_idempotent(
            &admin.pubkey(),
            owner,
            mint,
            &anchor_spl::token::ID,
        );
        self.send_ix(ix, &admin, &[&admin])
            .expect("create_spl_ata should succeed");
        spl_ata(owner, mint)
    }

    /// Mint `amount` SPL tokens to `dest_ata` using `self.admin` as mint authority.
    pub fn mint_spl_tokens(&mut self, mint: &Pubkey, dest_ata: &Pubkey, amount: u64) {
        let admin = self.admin.insecure_clone();
        let ix = spl_token::instruction::mint_to(
            &anchor_spl::token::ID,
            mint,
            dest_ata,
            &admin.pubkey(),
            &[],
            amount,
        )
        .unwrap();
        self.send_ix(ix, &admin, &[&admin])
            .expect("mint_spl_tokens should succeed");
    }

    /// Create an SPL ATA for `owner` (if needed) and mint `amount` tokens into it.
    pub fn fund_spl(&mut self, owner: &Pubkey, mint: &Pubkey, amount: u64) -> Pubkey {
        let ata = self.create_spl_ata(owner, mint);
        if amount > 0 {
            self.mint_spl_tokens(mint, &ata, amount);
        }
        ata
    }

    /// Read the token balance of a classic SPL Token account.
    pub fn spl_balance(&self, ata: &Pubkey) -> u64 {
        let account = self
            .svm
            .get_account(ata)
            .unwrap_or_else(|| panic!("SPL ATA {ata} not found"));
        spl_token::state::Account::unpack(&account.data)
            .expect("valid SPL token account")
            .amount
    }

    /// Read the token balance of a Token-2022 account (handles TLV extension bytes).
    pub fn token_2022_balance(&self, ata: &Pubkey) -> u64 {
        let account = self
            .svm
            .get_account(ata)
            .unwrap_or_else(|| panic!("Token-2022 ATA {ata} not found"));
        StateWithExtensions::<Token2022Account>::unpack(&account.data)
            .expect("valid Token-2022 account")
            .base
            .amount
    }

    /// Read the total supply of a Token-2022 mint (handles TLV extension bytes).
    pub fn token_2022_supply(&self, mint: &Pubkey) -> u64 {
        let account = self
            .svm
            .get_account(mint)
            .unwrap_or_else(|| panic!("Token-2022 mint {mint} not found"));
        StateWithExtensions::<Token2022Mint>::unpack(&account.data)
            .expect("valid Token-2022 mint")
            .base
            .supply
    }

    /// Set or update the `MockPrice` feed for `mint` via `IX-08` as `self.admin`.
    pub fn set_price(&mut self, mint: Pubkey, price: u64) {
        let admin = self.admin.insecure_clone();
        let ix = Instruction::new_with_bytes(
            tend::id(),
            &tend::instruction::SetPrice { price }.data(),
            tend::accounts::SetPrice {
                admin: admin.pubkey(),
                config: config_pda(),
                mint,
                price_feed: price_feed_pda(&mint),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        self.send_ix(ix, &admin, &[&admin])
            .expect("set_price should succeed");
    }

    /// Create a Creator 4 vault via `IX-03` and return its `vault` PDA address.
    pub fn create_vault(
        &mut self,
        creator: &Keypair,
        usdc_mint: Pubkey,
        vault_id: u64,
        weights: [u16; 4],
        asset_mints: &[Pubkey; 4],
    ) -> Pubkey {
        let vault = vault_pda(&creator.pubkey(), vault_id);
        let share_mint = share_mint_pda(&vault);
        let treasury = self.treasury.pubkey();

        let mut accounts = tend::accounts::CreateVault {
            creator: creator.pubkey(),
            config: config_pda(),
            treasury,
            vault,
            share_mint,
            creator_shares: token_2022_ata(&creator.pubkey(), &share_mint),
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

        let ix = Instruction::new_with_bytes(
            tend::id(),
            &tend::instruction::CreateVault { vault_id, weights }.data(),
            accounts,
        );
        // Request 400k CUs since create_vault initializes a Token-2022 mint + 6 ATAs in one tx.
        self.send_ixs(&[set_cu_limit_ix(400_000), ix], creator, &[creator])
            .expect("create_vault should succeed");
        vault
    }

    /// Advance LiteSVM's on-chain `Clock` sysvar by `delta_seconds`.
    pub fn warp_clock(&mut self, delta_seconds: i64) {
        let mut clock: Clock = self.svm.get_sysvar();
        clock.unix_timestamp += delta_seconds;
        self.svm.set_sysvar(&clock);
    }
}

/// Assert that a transaction failed with the exact expected `TendError` code (6000+).
pub fn assert_tend_error(res: TransactionResult, expected: TendError) {
    let expected_code: u32 = expected.into();
    match res {
        Ok(_) => panic!("Expected TendError code {expected_code}, but transaction succeeded"),
        Err(failed) => {
            let err_str = format!("{:?}", failed.err);
            let needle = format!("Custom({expected_code})");
            assert!(
                err_str.contains(&needle),
                "Expected error {needle}, got: {err_str}\nLogs:\n{}",
                failed.meta.logs.join("\n")
            );
        }
    }
}

// --- PDA Derivation Helpers ---

pub fn config_pda() -> Pubkey {
    Pubkey::find_program_address(&[CONFIG_SEED], &tend::id()).0
}

pub fn approved_asset_pda(mint: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[ASSET_SEED, mint.as_ref()], &tend::id()).0
}

pub fn price_feed_pda(mint: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[PRICE_SEED, mint.as_ref()], &tend::id()).0
}

pub fn vault_pda(creator: &Pubkey, vault_id: u64) -> Pubkey {
    Pubkey::find_program_address(
        &[VAULT_SEED, creator.as_ref(), &vault_id.to_le_bytes()],
        &tend::id(),
    )
    .0
}

pub fn share_mint_pda(vault: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[SHARES_SEED, vault.as_ref()], &tend::id()).0
}

pub fn reserve_pda() -> Pubkey {
    Pubkey::find_program_address(&[RESERVE_SEED], &tend::id()).0
}

pub fn user_position_pda(vault: &Pubkey, user: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[POSITION_SEED, vault.as_ref(), user.as_ref()], &tend::id()).0
}

pub fn spl_ata(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    get_associated_token_address_with_program_id(owner, mint, &anchor_spl::token::ID)
}

pub fn token_2022_ata(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    get_associated_token_address_with_program_id(owner, mint, &anchor_spl::token_2022::ID)
}

/// Build a `ComputeBudget::SetComputeUnitLimit` instruction for multi-ATA transactions.
pub fn set_cu_limit_ix(units: u32) -> Instruction {
    let mut data = Vec::with_capacity(5);
    data.push(2u8); // SetComputeUnitLimit discriminant
    data.extend_from_slice(&units.to_le_bytes());
    Instruction::new_with_bytes(
        "ComputeBudget111111111111111111111111111111".parse().unwrap(),
        &data,
        vec![],
    )
}
