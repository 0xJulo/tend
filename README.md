# Tend

**Social investing on Solana — creator-built 4-asset crypto & RWA vaults with Token-2022 shares and High-Water Mark performance fees.**  
Built as a **Solana Turbine** capstone project.

**Live Devnet App:** [https://tend-turbine.vercel.app/](https://tend-turbine.vercel.app/)

Tend lets creators launch public **Creator 4** tokenized vaults holding 4 approved Crypto, Stock, ETF, Commodity, or Treasury tokens at custom basis-point weights (`10,000` bps). Investors deposit `tendUSDC` and receive **Token-2022** vault shares (`NonTransferable` + `PermanentDelegate`), withdraw anytime as cash or the 4 underlying tokens, and pay performance fees strictly on profits above their personal high-water mark — settled either on redemption or via permissionless **Thursday 00:00 UTC Payday** cranks.

> **Devnet Capstone Project** — Uses on-chain `MockPrice` feeds and a funded `Reserve` PDA on Solana Devnet in place of mainnet Pyth oracles and Jupiter swaps.

---

## Live on Solana Devnet

| Component | Address |
| --- | --- |
| **Web App** | [https://tend-turbine.vercel.app/](https://tend-turbine.vercel.app/) |
| **Program ID** | [`7NW4YgCrjiG15JzKg27jp4JgVL5WpAatTzZ9QTqFp5r7`](https://explorer.solana.com/address/7NW4YgCrjiG15JzKg27jp4JgVL5WpAatTzZ9QTqFp5r7?cluster=devnet) |
| **Config PDA** | [`J7zdxbRWW4Y7avdYxKDT5ECef9jXMzrpZxJtnnCYCfsT`](https://explorer.solana.com/address/J7zdxbRWW4Y7avdYxKDT5ECef9jXMzrpZxJtnnCYCfsT?cluster=devnet) |
| **Reserve PDA** | [`3f61WVfSWdV2REgXdym2HEQ5ELA8yBZAAHjh7JbnFf25`](https://explorer.solana.com/address/3f61WVfSWdV2REgXdym2HEQ5ELA8yBZAAHjh7JbnFf25?cluster=devnet) |
| **Test USDC Mint (`tendUSDC`)** | [`HQDXZHAQixTQcr2mkyRsA5Z1rqThQMeKJam9EqW66PjD`](https://explorer.solana.com/address/HQDXZHAQixTQcr2mkyRsA5Z1rqThQMeKJam9EqW66PjD?cluster=devnet) |
| **Vault — Solana Core** *(40/30/20/10)* | [`Ds3mQBPGGxQzAdysAUbo33QQbEtr9Emd4HbdVd1oQBAP`](https://explorer.solana.com/address/Ds3mQBPGGxQzAdysAUbo33QQbEtr9Emd4HbdVd1oQBAP?cluster=devnet) |
| **Vault — Equal Split** *(25/25/25/25)* | [`5WCJvs7A9PtUa45ez8koopFnQUYZsdXz3K2YM5p9Ppn4`](https://explorer.solana.com/address/5WCJvs7A9PtUa45ez8koopFnQUYZsdXz3K2YM5p9Ppn4?cluster=devnet) |
| **Vault — All-Weather RWA 4** *(50/25/15/10)* | [`2SM5fiZ1XHgzSRUowBQqeezHU9Apj21LRpimVtaBDvg2`](https://explorer.solana.com/address/2SM5fiZ1XHgzSRUowBQqeezHU9Apj21LRpimVtaBDvg2?cluster=devnet) |

### Approved Devnet Assets (14 Crypto & RWA Tokens)
All 15 Devnet tokens (`tendUSDC` + 14 basket assets) carry on-chain Metaplex Token Metadata (`CreateMetadataAccountV3`):

- **Crypto:** `tendSOL`, `tendJUP`, `tendWIF`, `tendPYTH`
- **Tokenized Stocks:** `tendNVDA`, `tendAAPL`, `tendTSLA`, `tendMSFT`, `tendCOIN`
- **Tokenized ETFs:** `tendSPY`, `tendQQQ`
- **Commodities:** `tendGOLD`, `tendSLV`
- **Treasuries:** `tendTBILL`

---

## Web Application (`app/`)

Built with **Next.js 16 (App Router + Turbopack)**, **React 19**, **Tailwind CSS v4**, **`@solana/kit` v8**, **Wallet Standard** (`@solana/kit-plugin-wallet`), a **Codama**-generated typed program client, and **TanStack Query**.

- **Discover (`/`):** Live Creator 4 vault rows with theme filters (`All`, `Crypto`, `RWA & Stocks`, `Remixes`), sorting (`Featured`, `Top return`, `Highest TVL`), and a quick-invest modal.
- **Vault Detail (`/vault/[address]`):** Share price chart with rebalance markers, tabbed `Overview`, `Activity`, and `Terms & fees` views, `Remix` & `Share` actions, and a sticky `Invest` / `Redeem` card.
- **Portfolio (`/portfolio`):** Live 4-KPI header strip, slim position rows tracking personal High-Water Mark & accrued performance fees, aggregated **Your asset exposure** across all held vaults, `Created by you` management tab, and dual-mode redemption (Cash or 4 underlying tokens).
- **Create Vault (`/create`):** 3-step Creator 4 builder with searchable 14-asset Crypto & RWA picker, `?remix=` pre-fill, target weight sliders, and a sticky Vault Summary & Launch card.
- **Rebalance (`/rebalance/[address]`):** Creator-gated atomic weight rebalancing with live cooldown timer and planned Reserve swap preview.
- **Devnet Faucet:** Floating 1-click **`1000 tendUSDC`** callout backed by a rate-limited server route (`POST /api/faucet`).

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
├── app/                    # Next.js 16 + @solana/kit v8 + Codama web application
└── .github/workflows/      # CI (Rust unit tests, Clippy, Gitleaks secret scan)
```

---

## Building & Running Locally

### Anchor Program
**Prerequisites:** Rust (`stable`), Solana CLI `3.1+`, Anchor CLI `1.2.2`.

```bash
# 1. Build the SBF program
anchor build

# 2. Run all 59 tests (6 pure-Rust math unit tests + 51 LiteSVM & red-team tests + 2 stateful fuzz tests)
cargo test

# 3. Run the same Clippy static check used in GitHub CI
cargo clippy --lib -- -D warnings -A clippy::chunks_exact_to_as_chunks
```

### Web Frontend (`app/`)
**Prerequisites:** Bun `1.3+` (or Node.js `24+`).

```bash
cd app
bun install

# Optional: enable the local 1-click Devnet tendUSDC faucet by adding
# FAUCET_KEYPAIR_PATH=~/.config/solana/id.json (or FAUCET_AUTHORITY_SECRET=[...])
# to app/.env.local

bun run dev
```

To verify the production build locally:

```bash
cd app
bunx tsc --noEmit && bun run build
```

---

## Roadmap

- [x] **Week 1:** Anchor program (11 instructions), 59 unit / LiteSVM / stateful fuzz tests, full red-team security hardening, CI + secret scanning, and Solana Devnet deployment.
- [x] **Week 2:** Next.js 16 web application (`app/`) with Wallet Standard (Phantom / Backpack / Solflare), 14 Metaplex-named Crypto & RWA Devnet tokens, live Discover, Vault Detail, Portfolio, Create Vault, Rebalance, 1-click Devnet faucet, and live Vercel deployment at [tend-turbine.vercel.app](https://tend-turbine.vercel.app/).
