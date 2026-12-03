# Tend

**Tokenized social vaults on Solana.**

Tend lets creators launch public **Creator 4** tokenized vaults holding 4 approved SPL tokens at custom basis-point weights (`10,000` bps). Investors deposit USDC and receive **Token-2022** vault shares (`NonTransferable` + `PermanentDelegate`), withdraw anytime as USDC or the 4 underlying tokens, and pay performance fees strictly on profits above their personal high-water mark — settled either on redemption or via permissionless **Thursday 00:00 UTC Payday** cranks.

> **Devnet Capstone Project** — Uses on-chain `MockPrice` feeds and a funded `Reserve` PDA on Solana Devnet in place of mainnet Pyth oracles and Jupiter swaps.

---

## Live on Solana Devnet

| Component | Address |
| --- | --- |
| **Program ID** | [`7NW4YgCrjiG15JzKg27jp4JgVL5WpAatTzZ9QTqFp5r7`](https://explorer.solana.com/address/7NW4YgCrjiG15JzKg27jp4JgVL5WpAatTzZ9QTqFp5r7?cluster=devnet) |
| **Config PDA** | [`J7zdxbRWW4Y7avdYxKDT5ECef9jXMzrpZxJtnnCYCfsT`](https://explorer.solana.com/address/J7zdxbRWW4Y7avdYxKDT5ECef9jXMzrpZxJtnnCYCfsT?cluster=devnet) |
| **Reserve PDA** | [`3f61WVfSWdV2REgXdym2HEQ5ELA8yBZAAHjh7JbnFf25`](https://explorer.solana.com/address/3f61WVfSWdV2REgXdym2HEQ5ELA8yBZAAHjh7JbnFf25?cluster=devnet) |
| **Test USDC Mint** | [`HQDXZHAQixTQcr2mkyRsA5Z1rqThQMeKJam9EqW66PjD`](https://explorer.solana.com/address/HQDXZHAQixTQcr2mkyRsA5Z1rqThQMeKJam9EqW66PjD?cluster=devnet) |
| **Vault #1 — Solana Core** *(40/30/20/10)* | [`Ds3mQBPGGxQzAdysAUbo33QQbEtr9Emd4HbdVd1oQBAP`](https://explorer.solana.com/address/Ds3mQBPGGxQzAdysAUbo33QQbEtr9Emd4HbdVd1oQBAP?cluster=devnet) |
| **Vault #2 — Equal Split** *(25/25/25/25)* | [`5WCJvs7A9PtUa45ez8koopFnQUYZsdXz3K2YM5p9Ppn4`](https://explorer.solana.com/address/5WCJvs7A9PtUa45ez8koopFnQUYZsdXz3K2YM5p9Ppn4?cluster=devnet) |

All seeded devnet mints (`tSOL`, `tJUP`, `tWIF`, `tPYTH`), price feeds, and vault addresses are saved in [scripts/devnet-config.json](./scripts/devnet-config.json).

---

## Program Overview (11 Instructions)

### Admin Instructions (`programs/tend/src/instructions/admin/`)
| Instruction | Description |
| --- | --- |
| `initialize_config` | Initializes the global `Config` PDA (admin, canonical 6-decimal `usdc_mint`, treasury, rebalance cooldown, and capped fee rates). |
| `approve_asset` | Adds an SPL mint (up to 12 decimals, excluding USDC) to the allowlist with its `MockPrice` feed PDA. |
| `remove_asset` | Deactivates an approved asset so new vaults cannot include it while existing vaults keep working. |
| `set_price` | Sets or updates an asset's devnet `MockPrice` (non-zero, 6-decimal USDC per whole token). |
| `update_config` | Updates admin, cooldown (capped at 30 days), treasury, or fee rates. |

### User & Vault Instructions (`programs/tend/src/instructions/user/`)
| Instruction | Description |
| --- | --- |
| `create_vault` | Creates a Creator 4 vault with 4 distinct approved assets totalling `10,000` bps, initializes a Token-2022 `share_mint` (`NonTransferable` + `PermanentDelegate = vault`), and creates all required ATAs. |
| `deposit` | Transfers `deposit_fee` USDC to treasury, swaps `net_deposit` via the Reserve into the 4 vault assets, mints shares, and records/updates the user's weighted-average `UserPosition` high-water mark. |
| `rebalance` | Creator-only weight update enforcing cooldown, Reserve value preservation, and max 1% vault value loss. |
| `redeem_cash` | Burns shares, collects any profit-based performance fee in shares (creator & treasury exempt), swaps the net slice back to Reserve, and pays USDC to the user with slippage protection. |
| `redeem_tokens` | Burns shares, collects any performance fee in shares, and transfers the net pro-rata slice of all 4 underlying tokens straight to the user (creating ATAs on demand). |
| `settle_position` | Permissionless **Thursday 00:00 UTC** settlement: burns fee shares via Token-2022 Permanent Delegate, mints them to creator & treasury with zero share-supply drift and zero vault asset movement, and raises the user's high-water mark. |

---

## Key Security & Economic Design

- **Non-Transferable + Permanent Delegate Shares (Token-2022):** Prevents users from dodging personal high-water marks by transferring shares to fresh wallets, and enables weekly Thursday fee settlement without touching underlying vault assets.
- **ERC-4626 Virtual Shares / Assets Offset (`+1,000`):** Defends against first-depositor donation / share inflation attacks with negligible (`~0.001%`) impact on normal deposits.
- **Conservative `u128` Checked Math:** Every rounding direction favours the vault, Reserve, and protocol over the caller (`floor` on payouts/shares minted, `ceil` on fees and conservative valuations).
- **Red-Team Hardened:** Canonical `config.usdc_mint` enforcement, zero-address & Reserve-collision checks, pre-funding / pre-ATA griefing resistance on `create_vault`, zero-fee redemption resilience after treasury rotation, and strict `remaining_accounts` PDA/ATA verification.

---

## Repository Structure

```text
tend/
├── programs/tend/          # Anchor 1.2.2 Rust program & LiteSVM + fuzz test suite
├── idl/                    # Exported Anchor IDL (tend.json) & TypeScript types (tend.ts)
├── scripts/                # Devnet seed, Test-USDC faucet, and Thursday Payday keeper scripts
├── app/                    # Web frontend (Week 2)
└── .github/workflows/      # Light CI (Rust unit tests, Clippy, Gitleaks secret scan)
```

---

## Building & Testing Locally

**Prerequisites:** Rust (`stable`), Solana CLI `3.1+`, Anchor CLI `1.2.2`, Node.js `24+`.

```bash
# 1. Build the SBF program
anchor build

# 2. Run all 59 tests (6 pure-Rust math unit tests + 51 LiteSVM & red-team tests + 2 stateful fuzz tests)
cargo test

# 3. Run the same Clippy static check used in GitHub CI
cargo clippy --lib -- -D warnings -A clippy::chunks_exact_to_as_chunks
```

---

## Devnet Scripts

```bash
cd scripts
npm install

# Seed Test USDC, 4 sample tokens, Config, Reserve liquidity, and 2 sample vaults (idempotent)
npm run seed

# Mint Test USDC to any devnet wallet (default: 1,000 Test USDC)
npm run faucet -- <WALLET_ADDRESS> 1000

# Run the permissionless Thursday Payday keeper across all active UserPosition accounts
npm run settle
```

---

## Roadmap

- [x] **Week 1:** Anchor program (11 instructions), 59 unit / LiteSVM / stateful fuzz tests, full red-team security hardening, CI + secret scanning, Solana Devnet deployment, and seed / faucet / keeper scripts.
- [ ] **Week 2:** Web frontend (`app/`) with Wallet Standard (Phantom / Solflare), live vault browser, Test-USDC faucet button, deposit / redeem / rebalance UI, and Thursday Payday dashboard.
