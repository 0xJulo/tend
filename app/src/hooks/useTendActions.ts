"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { fetchEncodedAccounts, type Address, type Instruction } from "@solana/kit";
import {
  rpcTransactionPlanSendingExecutor,
  rpcTransactionPlanner,
} from "@solana/kit-plugin-rpc";
import { useClient } from "@solana/react";
import {
  getCreateAssociatedTokenIdempotentInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import {
  fetchConfig,
  findConfigPda,
  findReservePda,
  findShareMintPda,
  findVaultPda,
  getCreateVaultInstructionAsync,
  getDepositInstructionAsync,
  getRebalanceInstructionAsync,
  getRedeemCashInstructionAsync,
  getRedeemTokensInstructionAsync,
  getSettlePositionInstructionAsync,
  TEND_PROGRAM_ADDRESS,
  type Config,
} from "@/generated";
import type { AppClient } from "@/lib/solana/client";
import {
  buildCreateVaultRemainingAccounts,
  buildRedeemTokensRemainingAccounts,
  buildReserveSwapRemainingAccounts,
  buildSettleRemainingAccounts,
  findShareAta,
  findSplAta,
} from "@/lib/solana/atas";
import type { EnrichedVault } from "@/hooks/useTendData";
import { fromBaseUnits } from "@/lib/solana/math";
import { shortenAddress } from "@/lib/metadata/devnet";

async function postVaultMeta(payload: Record<string, unknown>): Promise<void> {
  try {
    await fetch("/api/vault-meta", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-fatal off-chain metadata write
  }
}

async function invalidateVaultAndPortfolio(
  queryClient: ReturnType<typeof useQueryClient>,
  vaultAddress: Address,
) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["tend", "vaults"] }),
    queryClient.invalidateQueries({ queryKey: ["tend", "vault", vaultAddress] }),
    queryClient.invalidateQueries({
      queryKey: ["tend", "vault-signatures", vaultAddress],
    }),
    queryClient.invalidateQueries({ queryKey: ["tend", "usdc-balance"] }),
    queryClient.invalidateQueries({ queryKey: ["tend", "portfolio"] }),
  ]);
}

export interface DepositParams {
  vault: EnrichedVault;
  amountBase: bigint;
  minSharesOut: bigint;
  config?: Config;
}

export interface DepositResult {
  signature: string;
  vaultAddress: Address;
  amountBase: bigint;
}

/**
 * `IX-04 deposit` — deposits Test USDC into a Creator 4 vault, swaps net USDC
 * across the 4 assets through the Devnet Reserve, mints Token-2022 shares, and
 * creates/updates the user's `UserPosition` HWM PDA.
 */
export function useDeposit() {
  const client = useClient<AppClient>();
  const queryClient = useQueryClient();

  return useMutation<DepositResult, unknown, DepositParams>({
    mutationFn: async ({ vault, amountBase, minSharesOut, config }) => {
      const connected = client.wallet.getState().connected;
      if (!connected || !connected.signer) {
        throw new Error("Connect a Solana Devnet wallet before depositing.");
      }
      if (amountBase <= 0n) {
        throw new Error("Enter a Test USDC amount greater than zero.");
      }

      const user = client.payer;
      const [[configPda], [reservePda]] = await Promise.all([
        findConfigPda(),
        findReservePda(),
      ]);

      const activeConfig =
        config ?? (await fetchConfig(client.rpc, configPda)).data;

      const [userUsdc, treasuryUsdc, reserveUsdc, remainingAccounts] =
        await Promise.all([
          findSplAta(user.address, vault.depositMint),
          findSplAta(activeConfig.treasury, vault.depositMint),
          findSplAta(reservePda, vault.depositMint),
          buildReserveSwapRemainingAccounts(
            vault.address,
            reservePda,
            vault.assets.map((a) => a.mint),
          ),
        ]);

      const baseIx = await getDepositInstructionAsync({
        user,
        config: configPda,
        vault: vault.address,
        shareMint: vault.shareMint,
        userUsdc,
        treasuryUsdc,
        reserve: reservePda,
        reserveUsdc,
        amount: amountBase,
        minSharesOut,
      });

      const fullIx = {
        ...baseIx,
        accounts: [...baseIx.accounts, ...remainingAccounts],
      };

      const result = await client.sendTransaction([fullIx]);
      const signature = String(result.context.signature);

      await postVaultMeta({
        vaultAddress: vault.address,
        name: vault.name,
        activity: {
          type: "deposit",
          summary: `${shortenAddress(user.address)} deposited ${fromBaseUnits(amountBase).toFixed(2)} tendUSDC`,
          actor: user.address,
          txSignature: signature,
        },
      });

      await invalidateVaultAndPortfolio(queryClient, vault.address);

      return { signature, vaultAddress: vault.address, amountBase };
    },
  });
}

export interface RedeemCashParams {
  vault: EnrichedVault;
  sharesBase: bigint;
  minUsdcOut: bigint;
  hasUserPosition: boolean;
  config?: Config;
}

export interface RedeemResult {
  signature: string;
  vaultAddress: Address;
  sharesBase: bigint;
  mode: "cash" | "tokens";
}

/**
 * `IX-06 redeem_cash` — burns Token-2022 vault shares, settles any HWM
 * performance fee in shares (0% if fee-exempt or below HWM), swaps the net
 * pro-rata tokens back through the Reserve, and transfers Test USDC to the user.
 */
export function useRedeemCash() {
  const client = useClient<AppClient>();
  const queryClient = useQueryClient();

  return useMutation<RedeemResult, unknown, RedeemCashParams>({
    mutationFn: async ({
      vault,
      sharesBase,
      minUsdcOut,
      hasUserPosition,
      config,
    }) => {
      const connected = client.wallet.getState().connected;
      if (!connected || !connected.signer) {
        throw new Error("Connect a Solana Devnet wallet before redeeming.");
      }
      if (sharesBase <= 0n) {
        throw new Error("Enter a share amount greater than zero.");
      }

      const user = client.payer;
      const [[configPda], [reservePda]] = await Promise.all([
        findConfigPda(),
        findReservePda(),
      ]);
      const activeConfig =
        config ?? (await fetchConfig(client.rpc, configPda)).data;

      const [
        userShares,
        userUsdc,
        creatorShares,
        treasuryShares,
        reserveUsdc,
        remainingAccounts,
      ] = await Promise.all([
        findShareAta(user.address, vault.shareMint),
        findSplAta(user.address, vault.depositMint),
        findShareAta(vault.authority, vault.shareMint),
        findShareAta(activeConfig.treasury, vault.shareMint),
        findSplAta(reservePda, vault.depositMint),
        buildReserveSwapRemainingAccounts(
          vault.address,
          reservePda,
          vault.assets.map((a) => a.mint),
        ),
      ]);

      const [userUsdcRaw] = await fetchEncodedAccounts(client.rpc, [userUsdc]);
      const instructions: Instruction[] = [];
      if (!userUsdcRaw?.exists) {
        instructions.push(
          getCreateAssociatedTokenIdempotentInstruction({
            payer: user,
            ata: userUsdc,
            owner: user.address,
            mint: vault.depositMint,
            tokenProgram: TOKEN_PROGRAM_ADDRESS,
          }),
        );
      }

      const baseIx = await getRedeemCashInstructionAsync({
        user,
        config: configPda,
        vault: vault.address,
        shareMint: vault.shareMint,
        userShares,
        // Anchor Option::None uses the program ID as placeholder for fee-exempt wallets without a UserPosition PDA.
        userPosition: hasUserPosition ? undefined : TEND_PROGRAM_ADDRESS,
        userUsdc,
        creatorShares,
        treasuryShares,
        reserve: reservePda,
        reserveUsdc,
        shares: sharesBase,
        minUsdcOut,
      });

      instructions.push({
        ...baseIx,
        accounts: [...baseIx.accounts, ...remainingAccounts],
      });

      const result = await client.sendTransaction(instructions);
      const signature = String(result.context.signature);

      await postVaultMeta({
        vaultAddress: vault.address,
        name: vault.name,
        activity: {
          type: "redeem",
          summary: `${shortenAddress(user.address)} redeemed ${fromBaseUnits(sharesBase).toFixed(2)} shares for tendUSDC`,
          actor: user.address,
          txSignature: signature,
        },
      });

      await invalidateVaultAndPortfolio(queryClient, vault.address);

      return { signature, vaultAddress: vault.address, sharesBase, mode: "cash" };
    },
  });
}

export interface RedeemTokensParams {
  vault: EnrichedVault;
  sharesBase: bigint;
  hasUserPosition: boolean;
  config?: Config;
}

/**
 * `IX-07 redeem_tokens` — burns Token-2022 vault shares, settles any HWM
 * performance fee in shares, creates missing underlying token ATAs idempotently,
 * and transfers the user's pro-rata slice of all 4 basket tokens directly.
 */
export function useRedeemTokens() {
  const client = useClient<AppClient>();
  const queryClient = useQueryClient();

  return useMutation<RedeemResult, unknown, RedeemTokensParams>({
    mutationFn: async ({ vault, sharesBase, hasUserPosition, config }) => {
      const connected = client.wallet.getState().connected;
      if (!connected || !connected.signer) {
        throw new Error("Connect a Solana Devnet wallet before redeeming.");
      }
      if (sharesBase <= 0n) {
        throw new Error("Enter a share amount greater than zero.");
      }

      const user = client.payer;
      const [configPda] = await findConfigPda();
      const activeConfig =
        config ?? (await fetchConfig(client.rpc, configPda)).data;

      const [userShares, creatorShares, treasuryShares, remainingAccounts] =
        await Promise.all([
          findShareAta(user.address, vault.shareMint),
          findShareAta(vault.authority, vault.shareMint),
          findShareAta(activeConfig.treasury, vault.shareMint),
          buildRedeemTokensRemainingAccounts(
            vault.address,
            user.address,
            vault.assets.map((a) => a.mint),
          ),
        ]);

      const baseIx = await getRedeemTokensInstructionAsync({
        user,
        config: configPda,
        vault: vault.address,
        shareMint: vault.shareMint,
        userShares,
        userPosition: hasUserPosition ? undefined : TEND_PROGRAM_ADDRESS,
        creatorShares,
        treasuryShares,
        shares: sharesBase,
      });

      const fullIx = {
        ...baseIx,
        accounts: [...baseIx.accounts, ...remainingAccounts],
      };

      // `redeem_tokens` touches 33 unique accounts (~1,211 bytes in v0 without a
      // ComputeBudget instruction). Disable resource limit estimation on this
      // cloned client so it fits cleanly inside the 1,232-byte v0 packet limit.
      const compactClient = client
        .use(
          rpcTransactionPlanner({
            version: 0,
            estimateResourceLimits: false,
          }),
        )
        .use(
          rpcTransactionPlanSendingExecutor({
            estimateResourceLimits: false,
          }),
        );

      const result = await compactClient.sendTransaction([fullIx]);
      const signature = String(result.context.signature);

      await postVaultMeta({
        vaultAddress: vault.address,
        name: vault.name,
        activity: {
          type: "redeem",
          summary: `${shortenAddress(user.address)} redeemed ${fromBaseUnits(sharesBase).toFixed(2)} shares for 4 tokens`,
          actor: user.address,
          txSignature: signature,
        },
      });

      await invalidateVaultAndPortfolio(queryClient, vault.address);

      return {
        signature,
        vaultAddress: vault.address,
        sharesBase,
        mode: "tokens",
      };
    },
  });
}

export interface SettlePositionParams {
  vault: EnrichedVault;
  targetUser?: Address;
  config?: Config;
}

export interface SettlePositionResult {
  signature: string;
  vaultAddress: Address;
  targetUser: Address;
}

/**
 * `IX-11 settle_position` — permissionless Thursday Payday settlement.
 * Settles accrued performance fee shares above the investor's HWM and advances
 * `UserPosition.last_settled_epoch` to the current Thursday 00:00 UTC epoch.
 */
export function useSettlePosition() {
  const client = useClient<AppClient>();
  const queryClient = useQueryClient();

  return useMutation<SettlePositionResult, unknown, SettlePositionParams>({
    mutationFn: async ({ vault, targetUser, config }) => {
      const connected = client.wallet.getState().connected;
      if (!connected || !connected.signer) {
        throw new Error("Connect a Solana Devnet wallet to settle a position.");
      }

      const caller = client.payer;
      const userAddr = targetUser ?? caller.address;
      const [configPda] = await findConfigPda();
      const activeConfig =
        config ?? (await fetchConfig(client.rpc, configPda)).data;

      const [userShares, creatorShares, treasuryShares, remainingAccounts] =
        await Promise.all([
          findShareAta(userAddr, vault.shareMint),
          findShareAta(vault.authority, vault.shareMint),
          findShareAta(activeConfig.treasury, vault.shareMint),
          buildSettleRemainingAccounts(
            vault.address,
            vault.assets.map((a) => a.mint),
          ),
        ]);

      const baseIx = await getSettlePositionInstructionAsync({
        caller,
        config: configPda,
        vault: vault.address,
        shareMint: vault.shareMint,
        user: userAddr,
        userShares,
        creator: vault.authority,
        treasury: activeConfig.treasury,
        creatorShares,
        treasuryShares,
      });

      const fullIx = {
        ...baseIx,
        accounts: [...baseIx.accounts, ...remainingAccounts],
      };

      const result = await client.sendTransaction([fullIx]);
      const signature = String(result.context.signature);

      await postVaultMeta({
        vaultAddress: vault.address,
        name: vault.name,
        activity: {
          type: "rebalance",
          summary: `Thursday Payday settled for ${shortenAddress(userAddr)}`,
          actor: caller.address,
          txSignature: signature,
        },
      });

      await invalidateVaultAndPortfolio(queryClient, vault.address);

      return { signature, vaultAddress: vault.address, targetUser: userAddr };
    },
  });
}

export interface CreateVaultParams {
  name: string;
  thesis?: string;
  remixedFrom?: { address: string; name: string };
  assetMints: readonly [Address, Address, Address, Address];
  weightsBps: readonly [number, number, number, number];
  config?: Config;
  existingVaults?: readonly EnrichedVault[];
}

export interface CreateVaultResult {
  signature: string;
  vaultAddress: Address;
  shareMint: Address;
  vaultId: bigint;
  name: string;
}

/**
 * `IX-03 create_vault` — creates a new Creator 4 vault PDA, Token-2022
 * non-transferable share mint, 4 vault token ATAs, and creator/treasury share
 * ATAs, then saves the public display name via `/api/vault-meta`.
 */
export function useCreateVault() {
  const client = useClient<AppClient>();
  const queryClient = useQueryClient();

  return useMutation<CreateVaultResult, unknown, CreateVaultParams>({
    mutationFn: async ({
      name,
      thesis,
      remixedFrom,
      assetMints,
      weightsBps,
      config,
      existingVaults,
    }) => {
      const connected = client.wallet.getState().connected;
      if (!connected || !connected.signer) {
        throw new Error("Connect a Solana Devnet wallet to create a vault.");
      }

      const creator = client.payer;
      const [configPda] = await findConfigPda();
      const activeConfig =
        config ?? (await fetchConfig(client.rpc, configPda)).data;

      // Pick the next unused sequential vaultId for this creator wallet
      let vaultId = 1n;
      if (existingVaults) {
        for (const v of existingVaults) {
          if (v.authority === creator.address && v.vaultId >= vaultId) {
            vaultId = v.vaultId + 1n;
          }
        }
      }

      let vaultPda: Address;
      for (let attempts = 0; attempts < 10; attempts++) {
        const [candidate] = await findVaultPda({
          creator: creator.address,
          vaultId,
        });
        const [existing] = await fetchEncodedAccounts(client.rpc, [candidate]);
        if (!existing?.exists) {
          vaultPda = candidate;
          break;
        }
        vaultId += 1n;
      }
      vaultPda ??= (await findVaultPda({ creator: creator.address, vaultId }))[0];

      const [shareMintPda] = await findShareMintPda({ vault: vaultPda });
      const [creatorShares, treasuryShares, remainingAccounts] =
        await Promise.all([
          findShareAta(creator.address, shareMintPda),
          findShareAta(activeConfig.treasury, shareMintPda),
          buildCreateVaultRemainingAccounts(vaultPda, assetMints),
        ]);

      const baseIx = await getCreateVaultInstructionAsync({
        creator,
        config: configPda,
        treasury: activeConfig.treasury,
        vault: vaultPda,
        shareMint: shareMintPda,
        creatorShares,
        treasuryShares,
        usdcMint: activeConfig.usdcMint,
        vaultId,
        weights: [...weightsBps],
      });

      const fullIx = {
        ...baseIx,
        accounts: [...baseIx.accounts, ...remainingAccounts],
      };

      const result = await client.sendTransaction([fullIx]);
      const signature = String(result.context.signature);

      const cleanName = name.trim().slice(0, 32) || `Vault #${vaultId}`;
      await postVaultMeta({
        vaultAddress: vaultPda,
        name: cleanName,
        ...(thesis?.trim() ? { thesis: thesis.trim().slice(0, 240) } : {}),
        ...(remixedFrom ? { remixedFrom } : {}),
        activity: {
          type: remixedFrom ? "remix" : "create",
          summary: remixedFrom
            ? `${shortenAddress(creator.address)} remixed from ${remixedFrom.name}`
            : `${shortenAddress(creator.address)} launched ${cleanName}`,
          actor: creator.address,
          txSignature: signature,
        },
      });

      if (remixedFrom) {
        await postVaultMeta({
          vaultAddress: remixedFrom.address,
          name: remixedFrom.name,
          activity: {
            type: "remix",
            summary: `${shortenAddress(creator.address)} remixed into ${cleanName}`,
            actor: creator.address,
            txSignature: signature,
          },
        });
      }

      await invalidateVaultAndPortfolio(queryClient, vaultPda);

      return {
        signature,
        vaultAddress: vaultPda,
        shareMint: shareMintPda,
        vaultId,
        name: cleanName,
      };
    },
  });
}

export interface RebalanceParams {
  vault: EnrichedVault;
  newWeightsBps: readonly [number, number, number, number];
  config?: Config;
}

export interface RebalanceResult {
  signature: string;
  vaultAddress: Address;
  newWeightsBps: readonly [number, number, number, number];
}

/**
 * `IX-05 rebalance` — updates a Creator 4 vault's target weights and settles
 * overweight/underweight token swaps atomically through the Devnet Reserve,
 * then publishes a holder alert banner via `/api/vault-meta`.
 */
export function useRebalance() {
  const client = useClient<AppClient>();
  const queryClient = useQueryClient();

  return useMutation<RebalanceResult, unknown, RebalanceParams>({
    mutationFn: async ({ vault, newWeightsBps, config }) => {
      const connected = client.wallet.getState().connected;
      if (!connected || !connected.signer) {
        throw new Error("Connect the vault creator wallet to rebalance.");
      }

      const creator = client.payer;
      if (creator.address !== vault.authority) {
        throw new Error("Only this vault's creator wallet can rebalance it.");
      }

      const [[configPda], [reservePda]] = await Promise.all([
        findConfigPda(),
        findReservePda(),
      ]);

      const remainingAccounts = await buildReserveSwapRemainingAccounts(
        vault.address,
        reservePda,
        vault.assets.map((a) => a.mint),
      );

      const baseIx = await getRebalanceInstructionAsync({
        creator,
        config: configPda,
        vault: vault.address,
        reserve: reservePda,
        newWeights: [...newWeightsBps],
      });

      const fullIx = {
        ...baseIx,
        accounts: [...baseIx.accounts, ...remainingAccounts],
      };

      const result = await client.sendTransaction([fullIx]);
      const signature = String(result.context.signature);

      const pctSummary = newWeightsBps
        .map((bps) => `${Math.round(bps / 100)}%`)
        .join(" / ");
      await postVaultMeta({
        vaultAddress: vault.address,
        name: vault.name,
        alert: {
          message: `${vault.name} weights updated to ${pctSummary} by creator.`,
          txSignature: signature,
        },
        activity: {
          type: "rebalance",
          summary: `Creator rebalanced weights to ${pctSummary}`,
          actor: creator.address,
          txSignature: signature,
        },
      });

      await invalidateVaultAndPortfolio(queryClient, vault.address);

      return { signature, vaultAddress: vault.address, newWeightsBps };
    },
  });
}
