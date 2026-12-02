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
    approved_asset_pda, config_pda, price_feed_pda, reserve_pda, set_cu_limit_ix, share_mint_pda,
    spl_ata, token_2022_ata, user_position_pda, TestEnv,
};
use solana_keypair::Keypair;
use solana_signer::Signer;
use tend::{
    constants::{EPOCH_SECONDS, VIRTUAL_ASSETS, VIRTUAL_SHARES},
    math::{asset_value_floor, share_price},
    state::UserPosition,
};

/// Tiny deterministic PRNG (xorshift64) so fuzz runs are 100% reproducible with zero extra deps.
struct Rng(u64);

impl Rng {
    fn new(seed: u64) -> Self {
        Self(seed.max(1))
    }

    fn next_u64(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        x
    }

    fn range(&mut self, min: u64, max_inclusive: u64) -> u64 {
        if min >= max_inclusive {
            return min;
        }
        min + (self.next_u64() % (max_inclusive - min + 1))
    }
}

/// Stateful fuzz harness tracking actors, prices, balances, and verifying all 8 global rules
/// (`REQ-30`–`34`, `REQ-46`, `REQ-57`, `REQ-58`) after every single instruction.
struct FuzzWorld {
    env: TestEnv,
    creator: Keypair,
    keeper: Keypair,
    investors: Vec<Keypair>,
    usdc_mint: Pubkey,
    mints: [Pubkey; 4],
    decimals: [u8; 4],
    prices: [u64; 4],
    vault: Pubkey,
    share_mint: Pubkey,
    treasury_usdc: Pubkey,
    reserve_usdc: Pubkey,
}

impl FuzzWorld {
    fn new(decimals: [u8; 4], initial_prices: [u64; 4]) -> Self {
        let mut env = TestEnv::new();
        let usdc_mint = env.init_default_config(); // 60s cooldown, 0.5% deposit fee, 10% perf fee (80/20)

        let mints = [
            env.create_mint(decimals[0]),
            env.create_mint(decimals[1]),
            env.create_mint(decimals[2]),
            env.create_mint(decimals[3]),
        ];
        let reserve = reserve_pda();

        // Deeply fund Reserve so random swaps rarely fail from liquidity exhaustion.
        for i in 0..4 {
            env.approve_asset(mints[i]);
            env.set_price(mints[i], initial_prices[i]);
            let big_amount = 10_000_000u64 * 10u64.pow(decimals[i] as u32);
            env.fund_spl(&reserve, &mints[i], big_amount);
        }

        let treasury_key = env.treasury.pubkey();
        let treasury_usdc = env.fund_spl(&treasury_key, &usdc_mint, 100_000_000_000);
        let reserve_usdc = env.fund_spl(&reserve, &usdc_mint, 1_000_000_000_000);

        let creator = env.create_funded_user();
        env.fund_spl(&creator.pubkey(), &usdc_mint, 100_000_000_000);
        let keeper = env.create_funded_user();

        let mut investors = Vec::new();
        for _ in 0..3 {
            let user = env.create_funded_user();
            env.fund_spl(&user.pubkey(), &usdc_mint, 100_000_000_000);
            investors.push(user);
        }

        let vault = env.create_vault(&creator, usdc_mint, 1, [4_000, 3_000, 2_000, 1_000], &mints);
        let share_mint = share_mint_pda(&vault);

        Self {
            env,
            creator,
            keeper,
            investors,
            usdc_mint,
            mints,
            decimals,
            prices: initial_prices,
            vault,
            share_mint,
            treasury_usdc,
            reserve_usdc,
        }
    }

    fn vault_balances(&self) -> [u64; 4] {
        [
            self.env.spl_balance(&spl_ata(&self.vault, &self.mints[0])),
            self.env.spl_balance(&spl_ata(&self.vault, &self.mints[1])),
            self.env.spl_balance(&spl_ata(&self.vault, &self.mints[2])),
            self.env.spl_balance(&spl_ata(&self.vault, &self.mints[3])),
        ]
    }

    fn vault_value_floor(&self) -> u128 {
        let bals = self.vault_balances();
        let mut total: u128 = 0;
        for i in 0..4 {
            total += asset_value_floor(bals[i], self.prices[i], self.decimals[i]).unwrap() as u128;
        }
        total
    }

    /// Exact Reserve total value scaled by 10^9 (common denominator across decimals <= 9)
    /// so `REQ-46` checks are mathematically exact with zero rounding slack.
    fn reserve_exact_value_scaled(&self) -> u128 {
        let reserve = reserve_pda();
        let mut total = (self.env.spl_balance(&self.reserve_usdc) as u128) * 1_000_000_000u128;
        for i in 0..4 {
            let bal = self.env.spl_balance(&spl_ata(&reserve, &self.mints[i])) as u128;
            let scale = 10u128.pow((9 - self.decimals[i]) as u32);
            total += bal * (self.prices[i] as u128) * scale;
        }
        total
    }

    fn share_balance(&self, owner: &Pubkey) -> u64 {
        let ata = token_2022_ata(owner, &self.share_mint);
        if self.env.svm.get_account(&ata).is_some() {
            self.env.token_2022_balance(&ata)
        } else {
            0
        }
    }

    fn user_position(&self, owner: &Pubkey) -> Option<UserPosition> {
        let pda = user_position_pda(&self.vault, owner);
        if self.env.svm.get_account(&pda).is_some() {
            Some(self.env.fetch_account(&pda))
        } else {
            None
        }
    }

    fn is_exempt(&self, user: &Pubkey) -> bool {
        *user == self.creator.pubkey() || *user == self.env.treasury.pubkey()
    }

    /// Attempt `IX-04: deposit` and assert `REQ-31`, `REQ-34`, `REQ-46` if it succeeds.
    fn try_deposit(&mut self, user: &Keypair, amount: u64) -> bool {
        let supply_before = self.env.token_2022_supply(&self.share_mint);
        let vault_val_before = self.vault_value_floor();
        let reserve_before = self.reserve_exact_value_scaled();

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

        if self.env.send_ix(ix, user, &[user]).is_err() {
            return false;
        }

        let supply_after = self.env.token_2022_supply(&self.share_mint);
        let vault_val_after = self.vault_value_floor();
        let reserve_after = self.reserve_exact_value_scaled();

        // REQ-46: Reserve exact value never decreases on a deposit swap.
        assert!(
            reserve_after >= reserve_before,
            "REQ-46 violated on deposit: reserve {reserve_before} -> {reserve_after}"
        );
        // REQ-31 & REQ-34: Existing shares never lose effective value per share on a deposit (H-1 virtual offset).
        if supply_before > 0 {
            let v_before = vault_val_before + VIRTUAL_ASSETS as u128;
            let v_after = vault_val_after + VIRTUAL_ASSETS as u128;
            let s_before = supply_before as u128 + VIRTUAL_SHARES as u128;
            let s_after = supply_after as u128 + VIRTUAL_SHARES as u128;
            assert!(
                v_after * s_before >= v_before * s_after,
                "REQ-31/34 violated on deposit: ({vault_val_before}/{supply_before}) -> ({vault_val_after}/{supply_after})"
            );
        }
        true
    }

    /// Update a random asset price and assert `REQ-33` (vault balances unchanged).
    fn set_random_price(&mut self, asset_idx: usize, new_price: u64) {
        let bals_before = self.vault_balances();
        self.env.set_price(self.mints[asset_idx], new_price);
        self.prices[asset_idx] = new_price;
        assert_eq!(self.vault_balances(), bals_before, "REQ-33 violated on set_price");
    }

    /// Attempt `IX-05: rebalance` and assert `REQ-32` and `REQ-46` if it succeeds.
    fn try_rebalance(&mut self, new_weights: [u16; 4]) -> bool {
        let vault_val_before = self.vault_value_floor();
        let reserve_before = self.reserve_exact_value_scaled();

        let reserve = reserve_pda();
        let creator = self.creator.insecure_clone();
        let mut accounts = tend::accounts::Rebalance {
            creator: creator.pubkey(),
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
        let ix = Instruction::new_with_bytes(
            tend::id(),
            &tend::instruction::Rebalance { new_weights }.data(),
            accounts,
        );

        if self.env.send_ix(ix, &creator, &[&creator]).is_err() {
            return false;
        }

        let vault_val_after = self.vault_value_floor();
        let reserve_after = self.reserve_exact_value_scaled();

        // REQ-32: Vault never loses more than 1% of its value during rebalance.
        assert!(
            vault_val_after * 10_000 >= vault_val_before * 9_900,
            "REQ-32 violated on rebalance: {vault_val_before} -> {vault_val_after}"
        );
        // REQ-46: Reserve exact value never decreases during rebalance.
        assert!(
            reserve_after >= reserve_before,
            "REQ-46 violated on rebalance: {reserve_before} -> {reserve_after}"
        );
        true
    }

    /// Attempt `IX-11: settle_position` and assert `REQ-33`, `REQ-57`, `REQ-58` if it succeeds.
    fn try_settle(&mut self, user: &Pubkey) -> bool {
        let pos_before = match self.user_position(user) {
            Some(p) => p,
            None => return false,
        };
        let supply_before = self.env.token_2022_supply(&self.share_mint);
        if supply_before == 0 {
            return false;
        }
        let vault_bals_before = self.vault_balances();
        let vault_val_before = self.vault_value_floor();
        let cur_price = share_price(vault_val_before, supply_before).unwrap();
        let user_shares_before = self.share_balance(user);

        let keeper = self.keeper.insecure_clone();
        let treasury = self.env.treasury.pubkey();
        let mut accounts = tend::accounts::SettlePosition {
            caller: keeper.pubkey(),
            config: config_pda(),
            vault: self.vault,
            share_mint: self.share_mint,
            user: *user,
            user_position: user_position_pda(&self.vault, user),
            user_shares: token_2022_ata(user, &self.share_mint),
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
        let ix = Instruction::new_with_bytes(
            tend::id(),
            &tend::instruction::SettlePosition {}.data(),
            accounts,
        );

        if self.env.send_ix(ix, &keeper, &[&keeper]).is_err() {
            return false;
        }

        // REQ-58 & REQ-33: Supply and all 4 vault balances are strictly unchanged.
        assert_eq!(
            self.env.token_2022_supply(&self.share_mint),
            supply_before,
            "REQ-58 violated: supply changed on settle_position"
        );
        assert_eq!(
            self.vault_balances(),
            vault_bals_before,
            "REQ-58/33 violated: vault balances changed on settle_position"
        );

        // REQ-57: Zero fee shares charged when current_price <= high_water_mark.
        if cur_price <= pos_before.high_water_mark {
            assert_eq!(
                self.share_balance(user),
                user_shares_before,
                "REQ-57 violated: fee charged while underwater in settle_position"
            );
        }
        true
    }

    /// Attempt `IX-06: redeem_cash` and assert `REQ-30`, `REQ-34`, `REQ-46`, `REQ-57` if it succeeds.
    fn try_redeem_cash(&mut self, user: &Keypair, shares: u64) -> bool {
        let supply_before = self.env.token_2022_supply(&self.share_mint);
        if shares == 0 || supply_before == 0 {
            return false;
        }
        let exempt = self.is_exempt(&user.pubkey());
        let pos_opt = self.user_position(&user.pubkey());
        let pos_arg = if exempt {
            None
        } else {
            Some(user_position_pda(&self.vault, &user.pubkey()))
        };

        let vault_val_before = self.vault_value_floor();
        let vault_bals_before = self.vault_balances();
        let cur_price = share_price(vault_val_before, supply_before).unwrap();
        let reserve_before = self.reserve_exact_value_scaled();
        let user_usdc_before = self.env.spl_balance(&spl_ata(&user.pubkey(), &self.usdc_mint));

        let reserve = reserve_pda();
        let treasury = self.env.treasury.pubkey();
        let mut accounts = tend::accounts::RedeemCash {
            user: user.pubkey(),
            config: config_pda(),
            vault: self.vault,
            share_mint: self.share_mint,
            user_shares: token_2022_ata(&user.pubkey(), &self.share_mint),
            user_position: pos_arg,
            user_usdc: spl_ata(&user.pubkey(), &self.usdc_mint),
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
        let ix = Instruction::new_with_bytes(
            tend::id(),
            &tend::instruction::RedeemCash {
                shares,
                min_usdc_out: 0,
            }
            .data(),
            accounts,
        );

        if self.env.send_ix(ix, user, &[user]).is_err() {
            return false;
        }

        let supply_after = self.env.token_2022_supply(&self.share_mint);
        let user_usdc_after = self.env.spl_balance(&spl_ata(&user.pubkey(), &self.usdc_mint));
        let usdc_received = user_usdc_after - user_usdc_before;
        let reserve_after = self.reserve_exact_value_scaled();
        let vault_bals_after = self.vault_balances();

        // REQ-30: Cash payout never exceeds redeemed shares' portion of vault value.
        assert!(
            (usdc_received as u128) * (supply_before as u128)
                <= (shares as u128) * vault_val_before,
            "REQ-30 violated on redeem_cash: paid {usdc_received} for {shares}/{supply_before} of {vault_val_before}"
        );
        // REQ-34: Remaining holders' per-share backing of every asset never falls.
        if supply_after > 0 {
            for i in 0..4 {
                assert!(
                    (vault_bals_after[i] as u128) * (supply_before as u128)
                        >= (vault_bals_before[i] as u128) * (supply_after as u128),
                    "REQ-34 violated on redeem_cash asset {i}"
                );
            }
        }
        // REQ-46: Reserve exact value never decreases on a cash redemption swap.
        assert!(
            reserve_after >= reserve_before,
            "REQ-46 violated on redeem_cash: reserve {reserve_before} -> {reserve_after}"
        );
        // REQ-57: Zero perf fee when exempt or when current_price <= high_water_mark.
        let fee_shares_minted = shares - (supply_before - supply_after);
        if exempt || pos_opt.is_some_and(|p| cur_price <= p.high_water_mark) {
            assert_eq!(
                fee_shares_minted, 0,
                "REQ-57 violated on redeem_cash: fee_shares={fee_shares_minted}"
            );
        }
        true
    }

    /// Attempt `IX-07: redeem_tokens` and assert `REQ-30`, `REQ-34`, `REQ-57` if it succeeds.
    fn try_redeem_tokens(&mut self, user: &Keypair, shares: u64) -> bool {
        let supply_before = self.env.token_2022_supply(&self.share_mint);
        if shares == 0 || supply_before == 0 {
            return false;
        }
        let exempt = self.is_exempt(&user.pubkey());
        let pos_opt = self.user_position(&user.pubkey());
        let pos_arg = if exempt {
            None
        } else {
            Some(user_position_pda(&self.vault, &user.pubkey()))
        };

        let vault_val_before = self.vault_value_floor();
        let vault_bals_before = self.vault_balances();
        let cur_price = share_price(vault_val_before, supply_before).unwrap();
        let user_tokens_before: [u64; 4] = std::array::from_fn(|i| {
            let ata = spl_ata(&user.pubkey(), &self.mints[i]);
            if self.env.svm.get_account(&ata).is_some() {
                self.env.spl_balance(&ata)
            } else {
                0
            }
        });

        let treasury = self.env.treasury.pubkey();
        let mut accounts = tend::accounts::RedeemTokens {
            user: user.pubkey(),
            config: config_pda(),
            vault: self.vault,
            share_mint: self.share_mint,
            user_shares: token_2022_ata(&user.pubkey(), &self.share_mint),
            user_position: pos_arg,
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
            accounts.push(AccountMeta::new(spl_ata(&user.pubkey(), &mint), false));
        }
        let ix = Instruction::new_with_bytes(
            tend::id(),
            &tend::instruction::RedeemTokens { shares }.data(),
            accounts,
        );

        if self
            .env
            .send_ixs(&[set_cu_limit_ix(400_000), ix], user, &[user])
            .is_err()
        {
            return false;
        }

        let supply_after = self.env.token_2022_supply(&self.share_mint);
        let vault_bals_after = self.vault_balances();

        // REQ-30 & REQ-34: Never overpay any token, and remaining per-share backing never falls.
        for i in 0..4 {
            let received =
                self.env.spl_balance(&spl_ata(&user.pubkey(), &self.mints[i])) - user_tokens_before[i];
            assert!(
                (received as u128) * (supply_before as u128)
                    <= (shares as u128) * (vault_bals_before[i] as u128),
                "REQ-30 violated on redeem_tokens asset {i}"
            );
            if supply_after > 0 {
                assert!(
                    (vault_bals_after[i] as u128) * (supply_before as u128)
                        >= (vault_bals_before[i] as u128) * (supply_after as u128),
                    "REQ-34 violated on redeem_tokens asset {i}"
                );
            }
        }
        // REQ-57: Zero perf fee when exempt or when current_price <= high_water_mark.
        let fee_shares_minted = shares - (supply_before - supply_after);
        if exempt || pos_opt.is_some_and(|p| cur_price <= p.high_water_mark) {
            assert_eq!(
                fee_shares_minted, 0,
                "REQ-57 violated on redeem_tokens: fee_shares={fee_shares_minted}"
            );
        }
        true
    }

    fn pick_actor(&self, idx: usize) -> Keypair {
        match idx % 5 {
            0 => self.investors[0].insecure_clone(),
            1 => self.investors[1].insecure_clone(),
            2 => self.investors[2].insecure_clone(),
            3 => self.creator.insecure_clone(),
            _ => self.env.treasury.insecure_clone(),
        }
    }
}

/// Generate 4 random non-zero weights summing strictly to `10_000`.
fn random_weights(rng: &mut Rng) -> [u16; 4] {
    let w0 = rng.range(500, 6_000) as u16;
    let w1 = rng.range(500, (9_000 - w0) as u64) as u16;
    let w2 = rng.range(500, (9_500 - w0 - w1) as u64) as u16;
    let w3 = 10_000 - w0 - w1 - w2;
    [w0, w1, w2, w3]
}

#[test]
fn fuzz_all_global_invariants_mixed_decimals() {
    // Mixed decimals (6, 8, 9, 6) and varied initial prices ($2.50, $0.75, $15.00, $1.25).
    let mut world = FuzzWorld::new([6, 8, 9, 6], [2_500_000, 750_000, 15_000_000, 1_250_000]);
    let mut rng = Rng::new(0x5EED_C4_001);

    // Seed initial liquidity so the vault starts active.
    let seed_user = world.investors[0].insecure_clone();
    assert!(world.try_deposit(&seed_user, 250_000_000));

    let (mut deposits, mut prices, mut rebalances, mut settles, mut cash_redeems, mut tok_redeems) =
        (0u32, 0u32, 0u32, 0u32, 0u32, 0u32);

    // Run 250 randomized stateful steps checking REQ-30..34, REQ-46, REQ-57, REQ-58 every step.
    for _ in 0..250 {
        let action = rng.range(0, 99);
        match action {
            // 25%: Deposit (random actor including creator/treasury, random size $1..$500)
            0..=24 => {
                let actor = world.pick_actor(rng.next_u64() as usize);
                let amount = rng.range(1_000_000, 500_000_000);
                if world.try_deposit(&actor, amount) {
                    deposits += 1;
                }
            }
            // 20%: Price swing (random asset moves to $0.25..$25.00)
            25..=44 => {
                let idx = (rng.next_u64() % 4) as usize;
                let new_price = rng.range(250_000, 25_000_000);
                world.set_random_price(idx, new_price);
                prices += 1;
            }
            // 15%: Warp clock (either +60s for rebalance cooldown or +1 week for Thursday Payday)
            45..=59 => {
                let bals_before = world.vault_balances();
                let delta = if rng.next_u64() % 2 == 0 {
                    60
                } else {
                    EPOCH_SECONDS
                };
                world.env.warp_clock(delta);
                assert_eq!(world.vault_balances(), bals_before, "REQ-33 violated on clock warp");
            }
            // 12%: Creator rebalance to random valid weights
            60..=71 => {
                let weights = random_weights(&mut rng);
                if world.try_rebalance(weights) {
                    rebalances += 1;
                }
            }
            // 10%: Permissionless Thursday settlement on random investor
            72..=81 => {
                let idx = (rng.next_u64() % 3) as usize;
                let target = world.investors[idx].pubkey();
                if world.try_settle(&target) {
                    settles += 1;
                }
            }
            // 10%: Cash redemption (partial or full, including exempt creator/treasury)
            82..=91 => {
                let actor = world.pick_actor(rng.next_u64() as usize);
                let bal = world.share_balance(&actor.pubkey());
                if bal > 0 {
                    let shares = if rng.next_u64() % 3 == 0 {
                        bal
                    } else {
                        rng.range(1, bal)
                    };
                    if world.try_redeem_cash(&actor, shares) {
                        cash_redeems += 1;
                    }
                }
            }
            // 8%: Token redemption (partial or full, including exempt creator/treasury)
            _ => {
                let actor = world.pick_actor(rng.next_u64() as usize);
                let bal = world.share_balance(&actor.pubkey());
                if bal > 0 {
                    let shares = if rng.next_u64() % 3 == 0 {
                        bal
                    } else {
                        rng.range(1, bal)
                    };
                    if world.try_redeem_tokens(&actor, shares) {
                        tok_redeems += 1;
                    }
                }
            }
        }
    }

    // Confirm the fuzzer meaningfully exercised every single instruction family!
    assert!(deposits >= 20, "too few deposits: {deposits}");
    assert!(prices >= 20, "too few price updates: {prices}");
    assert!(rebalances >= 5, "too few rebalances: {rebalances}");
    assert!(settles >= 5, "too few settlements: {settles}");
    assert!(cash_redeems >= 5, "too few cash redemptions: {cash_redeems}");
    assert!(tok_redeems >= 5, "too few token redemptions: {tok_redeems}");
}

#[test]
fn fuzz_req_34_tiny_dust_rounding_never_favors_caller() {
    // Dedicated dust-attack fuzz test (REQ-34): hammer tiny odd amounts at weird prime prices.
    let mut world = FuzzWorld::new([6, 8, 9, 6], [1_333_337, 2_718_281, 3_141_593, 999_983]);
    let mut rng = Rng::new(0xD057_999);

    let alice = world.investors[0].insecure_clone();
    let bob = world.investors[1].insecure_clone();
    assert!(world.try_deposit(&alice, 10_000_000)); // $10 seed

    for _ in 0..100 {
        let pick = rng.range(0, 4);
        match pick {
            // Tiny dust deposits ($0.0001 to $0.05)
            0 | 1 => {
                let dust = rng.range(100, 50_000);
                world.try_deposit(&bob, dust);
            }
            // Price wiggle + Thursday settlement
            2 => {
                let idx = (rng.next_u64() % 4) as usize;
                let p = rng.range(700_001, 4_999_999);
                world.set_random_price(idx, p);
                world.env.warp_clock(EPOCH_SECONDS);
                world.try_settle(&alice.pubkey());
                world.try_settle(&bob.pubkey());
            }
            // Tiny dust cash redemption (1 to 10_000 base share units)
            3 => {
                let bal = world.share_balance(&bob.pubkey());
                if bal > 0 {
                    let dust_shares = rng.range(1, bal.min(10_000));
                    world.try_redeem_cash(&bob, dust_shares);
                }
            }
            // Tiny dust token redemption (1 to 10_000 base share units)
            _ => {
                let bal = world.share_balance(&bob.pubkey());
                if bal > 0 {
                    let dust_shares = rng.range(1, bal.min(10_000));
                    world.try_redeem_tokens(&bob, dust_shares);
                }
            }
        }
    }
}
