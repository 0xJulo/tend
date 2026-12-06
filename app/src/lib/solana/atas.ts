import { AccountRole, type AccountMeta, type Address } from "@solana/kit";
import {
  findAssociatedTokenPda,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import { TOKEN_2022_PROGRAM_ADDRESS } from "@solana-program/token-2022";
import { findApprovedAssetPda, findPriceFeedPda } from "@/generated/pdas";

export { TOKEN_PROGRAM_ADDRESS, TOKEN_2022_PROGRAM_ADDRESS };

/** Derives a classic SPL Token Associated Token Account (used for USDC and the 4 vault assets). */
export async function findSplAta(
  owner: Address,
  mint: Address,
): Promise<Address> {
  const [ata] = await findAssociatedTokenPda({
    owner,
    mint,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  return ata;
}

/** Derives a Token-2022 Associated Token Account (used for Tend Non-Transferable share mints). */
export async function findShareAta(
  owner: Address,
  shareMint: Address,
): Promise<Address> {
  const [ata] = await findAssociatedTokenPda({
    owner,
    mint: shareMint,
    tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
  });
  return ata;
}

/**
 * Builds the 12 `remaining_accounts` for `IX-03 create_vault`:
 * per asset: `[mint (ro), approved_asset (ro), vault_token_account (rw)]`.
 */
export async function buildCreateVaultRemainingAccounts(
  vaultPda: Address,
  assetMints: readonly Address[],
): Promise<AccountMeta[]> {
  const tuples = await Promise.all(
    assetMints.map(async (mint): Promise<AccountMeta[]> => {
      const [[approvedAsset], vaultAta] = await Promise.all([
        findApprovedAssetPda({ mint }),
        findSplAta(vaultPda, mint),
      ]);
      return [
        { address: mint, role: AccountRole.READONLY },
        { address: approvedAsset, role: AccountRole.READONLY },
        { address: vaultAta, role: AccountRole.WRITABLE },
      ];
    }),
  );
  return tuples.flat();
}

/**
 * Builds the 16 `remaining_accounts` for `IX-04 deposit`, `IX-05 rebalance`, and `IX-06 redeem_cash`:
 * per asset: `[approved_asset (ro), price_feed (ro), vault_token_account (rw), reserve_token_account (rw)]`.
 */
export async function buildReserveSwapRemainingAccounts(
  vaultPda: Address,
  reservePda: Address,
  assetMints: readonly Address[],
): Promise<AccountMeta[]> {
  const tuples = await Promise.all(
    assetMints.map(async (mint): Promise<AccountMeta[]> => {
      const [[approvedAsset], [priceFeed], vaultAta, reserveAta] =
        await Promise.all([
          findApprovedAssetPda({ mint }),
          findPriceFeedPda({ mint }),
          findSplAta(vaultPda, mint),
          findSplAta(reservePda, mint),
        ]);
      return [
        { address: approvedAsset, role: AccountRole.READONLY },
        { address: priceFeed, role: AccountRole.READONLY },
        { address: vaultAta, role: AccountRole.WRITABLE },
        { address: reserveAta, role: AccountRole.WRITABLE },
      ];
    }),
  );
  return tuples.flat();
}

/**
 * Builds the 20 `remaining_accounts` for `IX-07 redeem_tokens`:
 * per asset: `[mint (ro), approved_asset (ro), price_feed (ro), vault_token_account (rw), user_token_account (rw)]`.
 */
export async function buildRedeemTokensRemainingAccounts(
  vaultPda: Address,
  user: Address,
  assetMints: readonly Address[],
): Promise<AccountMeta[]> {
  const tuples = await Promise.all(
    assetMints.map(async (mint): Promise<AccountMeta[]> => {
      const [[approvedAsset], [priceFeed], vaultAta, userAta] =
        await Promise.all([
          findApprovedAssetPda({ mint }),
          findPriceFeedPda({ mint }),
          findSplAta(vaultPda, mint),
          findSplAta(user, mint),
        ]);
      return [
        { address: mint, role: AccountRole.READONLY },
        { address: approvedAsset, role: AccountRole.READONLY },
        { address: priceFeed, role: AccountRole.READONLY },
        { address: vaultAta, role: AccountRole.WRITABLE },
        { address: userAta, role: AccountRole.WRITABLE },
      ];
    }),
  );
  return tuples.flat();
}

/**
 * Builds the 12 `remaining_accounts` for `IX-11 settle_position`:
 * per asset: `[approved_asset (ro), price_feed (ro), vault_token_account (ro)]`.
 */
export async function buildSettleRemainingAccounts(
  vaultPda: Address,
  assetMints: readonly Address[],
): Promise<AccountMeta[]> {
  const tuples = await Promise.all(
    assetMints.map(async (mint): Promise<AccountMeta[]> => {
      const [[approvedAsset], [priceFeed], vaultAta] = await Promise.all([
        findApprovedAssetPda({ mint }),
        findPriceFeedPda({ mint }),
        findSplAta(vaultPda, mint),
      ]);
      return [
        { address: approvedAsset, role: AccountRole.READONLY },
        { address: priceFeed, role: AccountRole.READONLY },
        { address: vaultAta, role: AccountRole.READONLY },
      ];
    }),
  );
  return tuples.flat();
}
