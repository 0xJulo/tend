"use client";

import { useQuery } from "@tanstack/react-query";
import {
  address,
  fetchEncodedAccounts,
  getBase58Decoder,
  getBase64Encoder,
  type Address,
  type Base58EncodedBytes,
  type MaybeEncodedAccount,
} from "@solana/kit";
import { useClient } from "@solana/react";
import { useConnectedWallet } from "@solana/kit-plugin-wallet/react";
import { decodeToken } from "@solana-program/token";
import { decodeMint } from "@solana-program/token-2022";
import {
  decodeApprovedAsset,
  decodeMockPrice,
  fetchConfig,
  fetchVault,
  findApprovedAssetPda,
  findConfigPda,
  findPriceFeedPda,
  getVaultDecoder,
  TEND_PROGRAM_ADDRESS,
  VAULT_DISCRIMINATOR,
  type Config,
  type Vault,
} from "@/generated";
import type { AppClient } from "@/lib/solana/client";
import { findSplAta } from "@/lib/solana/atas";
import {
  assetValueCeil,
  assetValueFloor,
  calcSharePrice,
  fromBaseUnits,
} from "@/lib/solana/math";
import {
  buildAnchoredMockSeries,
  DEVNET_USDC_MINT,
  getTokenMeta,
  getVaultDisplayName,
} from "@/lib/metadata/devnet";

export interface EnrichedVaultAsset {
  mint: Address;
  symbol: string;
  name: string;
  decimals: number;
  weightBps: number;
  weightPct: number;
  active: boolean;
  priceUsdcBase: bigint;
  priceUsdc: number;
  balanceBase: bigint;
  balanceUi: number;
  valueUsdcBase: bigint;
  valueUsdc: number;
}

export interface EnrichedVault {
  address: Address;
  vaultId: bigint;
  name: string;
  authority: Address;
  depositMint: Address;
  shareMint: Address;
  lastRebalanceSec: number;
  shareSupplyBase: bigint;
  shareSupplyUi: number;
  tvlUsdcBase: bigint;
  tvlUsdcCeilBase: bigint;
  tvlUsdc: number;
  sharePriceBase: bigint;
  sharePrice: number;
  returnPct: number;
  hasRemovedAsset: boolean;
  assets: EnrichedVaultAsset[];
  chartPoints: number[];
}

/** Fetches any number of accounts in chunks of 100 (Solana RPC limit for getMultipleAccounts). */
async function fetchEncodedAccountsBatched(
  client: AppClient,
  addresses: readonly Address[],
): Promise<Map<Address, MaybeEncodedAccount>> {
  const unique = [...new Set(addresses)];
  const map = new Map<Address, MaybeEncodedAccount>();
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    const results = await fetchEncodedAccounts(client.rpc, chunk);
    for (const acc of results) {
      map.set(acc.address, acc);
    }
  }
  return map;
}

/** Enriches one or more decoded `Vault` accounts with live balances, prices, TVL, and share price. */
async function enrichVaults(
  client: AppClient,
  rawVaults: ReadonlyArray<{ address: Address; data: Vault }>,
): Promise<EnrichedVault[]> {
  if (rawVaults.length === 0) return [];

  // Derive every auxiliary address we need across all vaults in parallel
  const allAddressesToFetch: Address[] = [];
  const perVaultDerived = await Promise.all(
    rawVaults.map(async ({ address: vaultAddr, data }) => {
      allAddressesToFetch.push(data.shareMint);
      const assetAddrs = await Promise.all(
        data.assets.map(async (aw) => {
          const [[approvedAsset], [priceFeed], vaultAta] = await Promise.all([
            findApprovedAssetPda({ mint: aw.mint }),
            findPriceFeedPda({ mint: aw.mint }),
            findSplAta(vaultAddr, aw.mint),
          ]);
          allAddressesToFetch.push(approvedAsset, priceFeed, vaultAta);
          return {
            mint: aw.mint,
            weightBps: aw.weightBps,
            approvedAsset,
            priceFeed,
            vaultAta,
          };
        }),
      );
      return { address: vaultAddr, data, assetAddrs };
    }),
  );

  // Single batched RPC fetch for all share mints, vault ATAs, approved assets, and mock prices
  const fetched = await fetchEncodedAccountsBatched(
    client,
    allAddressesToFetch,
  );

  return perVaultDerived.map(({ address: vaultAddr, data, assetAddrs }) => {
    const shareMintRaw = fetched.get(data.shareMint);
    const shareSupplyBase =
      shareMintRaw && shareMintRaw.exists
        ? decodeMint(shareMintRaw).data.supply
        : 0n;

    let tvlUsdcBase = 0n;
    let tvlUsdcCeilBase = 0n;
    let hasRemovedAsset = false;

    const assets: EnrichedVaultAsset[] = assetAddrs.map((entry) => {
      const approvedRaw = fetched.get(entry.approvedAsset);
      const priceRaw = fetched.get(entry.priceFeed);
      const ataRaw = fetched.get(entry.vaultAta);

      const approved =
        approvedRaw && approvedRaw.exists
          ? decodeApprovedAsset(approvedRaw).data
          : null;
      const decimals = approved?.decimals ?? 6;
      const active = approved?.active ?? false;
      if (!active) hasRemovedAsset = true;

      const priceUsdcBase =
        priceRaw && priceRaw.exists ? decodeMockPrice(priceRaw).data.price : 0n;
      const balanceBase =
        ataRaw && ataRaw.exists ? decodeToken(ataRaw).data.amount : 0n;

      const valueFloor = assetValueFloor(balanceBase, priceUsdcBase, decimals);
      const valueCeil = assetValueCeil(balanceBase, priceUsdcBase, decimals);
      tvlUsdcBase += valueFloor;
      tvlUsdcCeilBase += valueCeil;

      const meta = getTokenMeta(entry.mint, decimals);
      return {
        mint: entry.mint,
        symbol: meta.symbol,
        name: meta.name,
        decimals,
        weightBps: entry.weightBps,
        weightPct: entry.weightBps / 100,
        active,
        priceUsdcBase,
        priceUsdc: fromBaseUnits(priceUsdcBase, 6),
        balanceBase,
        balanceUi: fromBaseUnits(balanceBase, decimals),
        valueUsdcBase: valueFloor,
        valueUsdc: fromBaseUnits(valueFloor, 6),
      };
    });

    const sharePriceBase = calcSharePrice(tvlUsdcBase, shareSupplyBase);
    const sharePrice = fromBaseUnits(sharePriceBase, 6);
    const returnPct = (sharePrice - 1.0) * 100;

    return {
      address: vaultAddr,
      vaultId: data.vaultId,
      name: getVaultDisplayName(vaultAddr, data.vaultId),
      authority: data.authority,
      depositMint: data.depositMint,
      shareMint: data.shareMint,
      lastRebalanceSec: Number(data.lastRebalance),
      shareSupplyBase,
      shareSupplyUi: fromBaseUnits(shareSupplyBase, 6),
      tvlUsdcBase,
      tvlUsdcCeilBase,
      tvlUsdc: fromBaseUnits(tvlUsdcBase, 6),
      sharePriceBase,
      sharePrice,
      returnPct,
      hasRemovedAsset,
      assets,
      chartPoints: buildAnchoredMockSeries(vaultAddr, sharePrice, 18),
    };
  });
}

/** Fetches the single global Tend `Config` PDA from Devnet. */
export function useConfig() {
  const client = useClient<AppClient>();
  return useQuery<Config>({
    queryKey: ["tend", "config"],
    queryFn: async () => {
      const [configPda] = await findConfigPda();
      const acc = await fetchConfig(client.rpc, configPda);
      return acc.data;
    },
    staleTime: 60_000,
  });
}

/** Fetches and enriches all Creator 4 vaults deployed on Devnet. */
export function useVaults() {
  const client = useClient<AppClient>();
  return useQuery<EnrichedVault[]>({
    queryKey: ["tend", "vaults"],
    queryFn: async () => {
      const discBase58 = getBase58Decoder().decode(
        VAULT_DISCRIMINATOR,
      ) as Base58EncodedBytes;

      const programAccounts = await client.rpc
        .getProgramAccounts(TEND_PROGRAM_ADDRESS, {
          encoding: "base64",
          filters: [
            {
              memcmp: {
                offset: 0n,
                bytes: discBase58,
                encoding: "base58",
              },
            },
          ],
        })
        .send();

      const decoder = getVaultDecoder();
      const b64Encoder = getBase64Encoder();

      const decoded = programAccounts.map((item) => ({
        address: item.pubkey,
        data: decoder.decode(b64Encoder.encode(item.account.data[0])),
      }));

      const enriched = await enrichVaults(client, decoded);
      return enriched.sort((a, b) => Number(a.vaultId - b.vaultId));
    },
    staleTime: 20_000,
  });
}

/** Fetches and enriches a single Creator 4 vault by its PDA address. */
export function useVaultDetail(vaultAddressStr: string | undefined) {
  const client = useClient<AppClient>();
  return useQuery<EnrichedVault>({
    queryKey: ["tend", "vault", vaultAddressStr],
    enabled: Boolean(vaultAddressStr),
    queryFn: async () => {
      const vaultAddr = address(vaultAddressStr!);
      const acc = await fetchVault(client.rpc, vaultAddr);
      const [enriched] = await enrichVaults(client, [
        { address: acc.address, data: acc.data },
      ]);
      return enriched;
    },
    staleTime: 15_000,
  });
}

/** Fetches the connected wallet's Devnet mock USDC balance (`0n` when disconnected or ATA not created yet). */
export function useWalletUsdcBalance(usdcMint?: Address) {
  const client = useClient<AppClient>();
  const connected = useConnectedWallet(client);
  const walletAddr = connected?.account.address;
  const mint = usdcMint ?? DEVNET_USDC_MINT;

  return useQuery<{ base: bigint; ui: number }>({
    queryKey: ["tend", "usdc-balance", walletAddr, mint],
    enabled: Boolean(walletAddr),
    queryFn: async () => {
      const ata = await findSplAta(address(walletAddr!), mint);
      const [raw] = await fetchEncodedAccounts(client.rpc, [ata]);
      const base = raw && raw.exists ? decodeToken(raw).data.amount : 0n;
      return { base, ui: fromBaseUnits(base, 6) };
    },
    staleTime: 10_000,
  });
}
