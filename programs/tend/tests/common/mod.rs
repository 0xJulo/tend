#![allow(dead_code)]

use anchor_lang::{
    prelude::Pubkey,
    solana_program::{
        instruction::{AccountMeta, Instruction},
        program_pack::Pack,
        system_program,
    },
    AccountDeserialize, InstructionData, ToAccountMetas,
};
use anchor_spl::{
    associated_token::get_associated_token_address_with_program_id,
    token::spl_token,
};
use litesvm::{types::TransactionResult, LiteSVM};
use solana_keypair::Keypair;
use solana_message::{Message, VersionedMessage};
use solana_signer::Signer;
use solana_transaction::versioned::VersionedTransaction;
use tend::{
    constants::{ASSET_SEED, CONFIG_SEED, PRICE_SEED, SHARES_SEED, VAULT_SEED},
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

    /// Initialize `Config` with standard test defaults:
    /// cooldown = 60s, deposit_fee = 50 bps (0.50%), perf_fee = 1000 bps (10%), treasury_split = 2000 bps (20%).
    pub fn init_default_config(&mut self) {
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
                config: config_pda(),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        let admin = self.admin.insecure_clone();
        self.send_ix(ix, &admin, &[&admin])
            .expect("init_default_config should succeed");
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

pub fn spl_ata(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    get_associated_token_address_with_program_id(owner, mint, &anchor_spl::token::ID)
}

pub fn token_2022_ata(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    get_associated_token_address_with_program_id(owner, mint, &anchor_spl::token_2022::ID)
}
