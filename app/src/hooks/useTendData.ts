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
import {
  decodeMint,
  decodeToken as decodeToken2022,
} from "@solana-program/token-2022";
import {
  APPROVED_ASSET_DISCRIMINATOR,
  decodeApprovedAsset,
  decodeMockPrice,
  decodeUserPosition,
  fetchConfig,
  fetchVault,
  findApprovedAssetPda,
  findConfigPda,
  findPriceFeedPda,
  findUserPositionPda,
  getApprovedAssetDecoder,
  getVaultDecoder,
  TEND_PROGRAM_ADDRESS,
  VAULT_DISCRIMINATOR,
  type Config,
  type Vault,
} from "@/generated";
import type {
  VaultActivityItem,
  VaultAlertRecord,
  VaultMetaStore,
  VaultRemixSource,
} from "@/app/api/vault-meta/route";
import { PRICE_SCALE } from "@/generated/constants/tend";
import type { AppClient } from "@/lib/solana/client";
import { findShareAta, findSplAta } from "@/lib/solana/atas";
import {
  assetValueCeil,
  assetValueFloor,
  calcPerformanceFee,
  calcSharePrice,
  currentEpoch,
  fromBaseUnits,
  mulDivFloor,
} from "@/lib/solana/math";
import {
  buildAnchoredMockSeries,
  DEVNET_USDC_MINT,
  getTokenMeta,
  getVaultDisplayName,
  SEEDED_VAULT_THESES,
  type TokenCategory,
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
  creatorSharesBase: bigint;
  creatorSharesUi: number;
  creatorStakeUsdc: number;
  creatorStakePct: number;
  thesis?: string;
  remixedFrom?: VaultRemixSource;
  lastAlert?: VaultAlertRecord;
  activity: VaultActivityItem[];
}

export interface LiveApprovedAsset {
  approvedAssetPda: Address;
  mint: Address;
  priceFeedPda: Address;
  symbol: string;
  name: string;
  category: TokenCategory;
  decimals: number;
  active: boolean;
  priceUsdcBase: bigint;
  priceUsdc: number;
}

async function fetchVaultMetaMap(): Promise<VaultMetaStore> {
  try {
    const res = await fetch("/api/vault-meta", { cache: "no-store" });
    if (!res.ok) return {};
    const data = (await res.json()) as { vaults?: VaultMetaStore };
    return data.vaults ?? {};
  } catch {
    return {};
  }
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
  vaultMeta: VaultMetaStore,
): Promise<EnrichedVault[]> {
  if (rawVaults.length === 0) return [];

  // Derive every auxiliary address we need across all vaults in parallel
  const allAddressesToFetch: Address[] = [];
  const perVaultDerived = await Promise.all(
    rawVaults.map(async ({ address: vaultAddr, data }) => {
      const creatorShareAta = await findShareAta(data.authority, data.shareMint);
      allAddressesToFetch.push(data.shareMint, creatorShareAta);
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
      return { address: vaultAddr, data, creatorShareAta, assetAddrs };
    }),
  );

  // Single batched RPC fetch for all share mints, creator share ATAs, vault ATAs, approved assets, and mock prices
  const fetched = await fetchEncodedAccountsBatched(
    client,
    allAddressesToFetch,
  );

  return perVaultDerived.map(
    ({ address: vaultAddr, data, creatorShareAta, assetAddrs }) => {
      const shareMintRaw = fetched.get(data.shareMint);
      const shareSupplyBase =
        shareMintRaw && shareMintRaw.exists
          ? decodeMint(shareMintRaw).data.supply
          : 0n;

      const creatorShareRaw = fetched.get(creatorShareAta);
      const creatorSharesBase =
        creatorShareRaw && creatorShareRaw.exists
          ? decodeToken2022(creatorShareRaw).data.amount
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

    const creatorSharesUi = fromBaseUnits(creatorSharesBase, 6);
    const creatorStakeUsdc = fromBaseUnits(
      mulDivFloor(creatorSharesBase, sharePriceBase, PRICE_SCALE),
      6,
    );
    const creatorStakePct =
      shareSupplyBase > 0n
        ? (Number(creatorSharesBase) / Number(shareSupplyBase)) * 100
        : 0;

    const offchainNames: Record<string, string> = {};
    for (const [addr, rec] of Object.entries(vaultMeta)) {
      if (rec.name) offchainNames[addr] = rec.name;
    }

    const metaRec = vaultMeta[vaultAddr];

    return {
      address: vaultAddr,
      vaultId: data.vaultId,
      name: getVaultDisplayName(vaultAddr, data.vaultId, offchainNames),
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
      creatorSharesBase,
      creatorSharesUi,
      creatorStakeUsdc,
      creatorStakePct,
      thesis: metaRec?.thesis ?? SEEDED_VAULT_THESES[vaultAddr],
      remixedFrom: metaRec?.remixedFrom,
      lastAlert: metaRec?.lastAlert,
      activity: metaRec?.activity ?? [],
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

      const [programAccounts, vaultMeta] = await Promise.all([
        client.rpc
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
          .send(),
        fetchVaultMetaMap(),
      ]);

      const decoder = getVaultDecoder();
      const b64Encoder = getBase64Encoder();

      const decoded = programAccounts.map((item) => ({
        address: item.pubkey,
        data: decoder.decode(b64Encoder.encode(item.account.data[0])),
      }));

      const enriched = await enrichVaults(client, decoded, vaultMeta);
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
      const [acc, vaultMeta] = await Promise.all([
        fetchVault(client.rpc, vaultAddr),
        fetchVaultMetaMap(),
      ]);
      const [enriched] = await enrichVaults(
        client,
        [{ address: acc.address, data: acc.data }],
        vaultMeta,
      );
      return enriched;
    },
    staleTime: 15_000,
  });
}

export interface VaultChainSignature {
  signature: string;
  blockTimeSec: number | null;
  failed: boolean;
}

/** Fetches the most recent confirmed Devnet signatures touching a vault PDA (1 fast RPC call). */
export function useVaultSignatures(vaultAddressStr: string | undefined) {
  const client = useClient<AppClient>();
  return useQuery<VaultChainSignature[]>({
    queryKey: ["tend", "vault-signatures", vaultAddressStr],
    enabled: Boolean(vaultAddressStr),
    queryFn: async () => {
      const sigs = await client.rpc
        .getSignaturesForAddress(address(vaultAddressStr!), { limit: 8 })
        .send();
      return sigs.map((s) => ({
        signature: String(s.signature),
        blockTimeSec: s.blockTime !== null ? Number(s.blockTime) : null,
        failed: s.err !== null,
      }));
    },
    staleTime: 20_000,
  });
}

/** Fetches the most recent confirmed Devnet signatures touching the Tend program globally (1 fast RPC call). */
export function useProgramSignatures() {
  const client = useClient<AppClient>();
  return useQuery<VaultChainSignature[]>({
    queryKey: ["tend", "program-signatures"],
    queryFn: async () => {
      const sigs = await client.rpc
        .getSignaturesForAddress(TEND_PROGRAM_ADDRESS, { limit: 10 })
        .send();
      return sigs.map((s) => ({
        signature: String(s.signature),
        blockTimeSec: s.blockTime !== null ? Number(s.blockTime) : null,
        failed: s.err !== null,
      }));
    },
    staleTime: 30_000,
  });
}

/** Fetches all on-chain `ApprovedAsset` + `MockPrice` accounts from Devnet (active + inactive). */
export function useApprovedAssets(onlyActive = true) {
  const client = useClient<AppClient>();

  return useQuery<LiveApprovedAsset[]>({
    queryKey: ["tend", "approved-assets", onlyActive],
    queryFn: async () => {
      const discBase58 = getBase58Decoder().decode(
        APPROVED_ASSET_DISCRIMINATOR,
      ) as Base58EncodedBytes;

      const accounts = await client.rpc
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

      const decoder = getApprovedAssetDecoder();
      const b64Encoder = getBase64Encoder();

      const decoded = accounts
        .map((item) => ({
          approvedAssetPda: item.pubkey,
          data: decoder.decode(b64Encoder.encode(item.account.data[0])),
        }))
        .filter((item) => (onlyActive ? item.data.active : true));

      if (decoded.length === 0) return [];

      const priceFeeds = decoded.map((d) => d.data.priceFeed);
      const fetchedPrices = await fetchEncodedAccountsBatched(
        client,
        priceFeeds,
      );

      const categoryOrder: Record<TokenCategory, number> = {
        Crypto: 0,
        Stocks: 1,
        ETFs: 2,
        Commodities: 3,
        Treasuries: 4,
      };

      return decoded
        .map(({ approvedAssetPda, data }) => {
          const priceRaw = fetchedPrices.get(data.priceFeed);
          const priceUsdcBase =
            priceRaw && priceRaw.exists
              ? decodeMockPrice(priceRaw).data.price
              : 0n;
          const meta = getTokenMeta(data.mint, data.decimals);
          return {
            approvedAssetPda,
            mint: data.mint,
            priceFeedPda: data.priceFeed,
            symbol: meta.symbol,
            name: meta.name,
            category: meta.category,
            decimals: data.decimals,
            active: data.active,
            priceUsdcBase,
            priceUsdc: fromBaseUnits(priceUsdcBase, 6),
          };
        })
        .sort((a, b) => {
          const catDiff = categoryOrder[a.category] - categoryOrder[b.category];
          if (catDiff !== 0) return catDiff;
          return a.symbol.localeCompare(b.symbol);
        });
    },
    staleTime: 30_000,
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

export interface PortfolioPosition {
  vault: EnrichedVault;
  sharesBase: bigint;
  sharesUi: number;
  positionValueUsdcBase: bigint;
  positionValueUsdc: number;
  hasUserPosition: boolean;
  isFeeExempt: boolean;
  hwmBase: bigint;
  hwm: number;
  lastSettledEpoch: bigint | null;
  aboveHwm: boolean;
  pnlUsdc: number;
  pnlPct: number;
  openPerfFeeSharesBase: bigint;
  openPerfFeeSharesUi: number;
  openPerfFeeUsdc: number;
  canSettleNow: boolean;
}

export interface CreatedVaultSummary {
  vault: EnrichedVault;
  creatorSharesBase: bigint;
  creatorSharesUi: number;
  creatorSharesValueUsdc: number;
  hasUserPosition: boolean;
}

export interface PortfolioData {
  positions: PortfolioPosition[];
  createdVaults: CreatedVaultSummary[];
  totalValueUsdc: number;
  totalPnlUsdc: number;
  totalPnlPct: number;
  totalOpenPerfFeeUsdc: number;
  totalCreatorSharesBase: bigint;
  totalCreatorSharesUi: number;
  totalCreatorValueUsdc: number;
}

/**
 * Fetches the connected wallet's live Token-2022 share balances and personal
 * `UserPosition` HWM PDAs across every deployed Devnet vault in a single
 * batched RPC call.
 */
export function usePortfolio() {
  const client = useClient<AppClient>();
  const connected = useConnectedWallet(client);
  const walletAddrStr = connected?.account.address;
  const { data: vaults, isLoading: vaultsLoading } = useVaults();
  const { data: config, isLoading: configLoading } = useConfig();

  const query = useQuery<PortfolioData>({
    queryKey: [
      "tend",
      "portfolio",
      walletAddrStr,
      vaults?.map((v) => `${v.address}:${v.shareSupplyBase}:${v.tvlUsdcBase}`).join("|"),
    ],
    enabled: Boolean(walletAddrStr && vaults && config),
    queryFn: async () => {
      const walletAddr = address(walletAddrStr!);
      const allVaults = vaults!;
      const cfg = config!;

      if (allVaults.length === 0) {
        return {
          positions: [],
          createdVaults: [],
          totalValueUsdc: 0,
          totalPnlUsdc: 0,
          totalPnlPct: 0,
          totalOpenPerfFeeUsdc: 0,
          totalCreatorSharesBase: 0n,
          totalCreatorSharesUi: 0,
          totalCreatorValueUsdc: 0,
        };
      }

      const derived = await Promise.all(
        allVaults.map(async (vault) => {
          const [shareAta, [userPositionPda]] = await Promise.all([
            findShareAta(walletAddr, vault.shareMint),
            findUserPositionPda({ vault: vault.address, user: walletAddr }),
          ]);
          return { vault, shareAta, userPositionPda };
        }),
      );

      const fetched = await fetchEncodedAccountsBatched(
        client,
        derived.flatMap((d) => [d.shareAta, d.userPositionPda]),
      );

      const nowEpoch = currentEpoch(Math.floor(Date.now() / 1000));
      const positions: PortfolioPosition[] = [];
      const createdVaults: CreatedVaultSummary[] = [];

      let totalValueUsdc = 0;
      let totalCostBasisUsdc = 0;
      let totalOpenPerfFeeUsdc = 0;
      let totalCreatorSharesBase = 0n;
      let totalCreatorValueUsdc = 0;

      for (const { vault, shareAta, userPositionPda } of derived) {
        const shareRaw = fetched.get(shareAta);
        const posRaw = fetched.get(userPositionPda);

        const sharesBase =
          shareRaw && shareRaw.exists
            ? decodeToken2022(shareRaw).data.amount
            : 0n;
        const sharesUi = fromBaseUnits(sharesBase, 6);
        const positionValueUsdcBase = mulDivFloor(
          sharesBase,
          vault.sharePriceBase,
          PRICE_SCALE,
        );
        const positionValueUsdc = fromBaseUnits(positionValueUsdcBase, 6);

        const hasUserPosition = Boolean(posRaw && posRaw.exists);
        const userPos =
          posRaw && posRaw.exists ? decodeUserPosition(posRaw).data : null;

        const isCreator = walletAddr === vault.authority;
        const isTreasury = walletAddr === cfg.treasury;
        const isFeeExempt = isCreator || isTreasury;

        if (isCreator) {
          createdVaults.push({
            vault,
            creatorSharesBase: sharesBase,
            creatorSharesUi: sharesUi,
            creatorSharesValueUsdc: positionValueUsdc,
            hasUserPosition,
          });
          totalCreatorSharesBase += sharesBase;
          totalCreatorValueUsdc += positionValueUsdc;
        }

        if (sharesBase > 0n) {
          const hwmBase = userPos ? userPos.highWaterMark : vault.sharePriceBase;
          const hwm = fromBaseUnits(hwmBase, 6);
          const lastSettledEpoch = userPos ? userPos.lastSettledEpoch : null;
          const aboveHwm =
            !isFeeExempt && hasUserPosition && vault.sharePriceBase > hwmBase;

          const { feeShares } =
            !isFeeExempt && hasUserPosition
              ? calcPerformanceFee(
                  sharesBase,
                  vault.sharePriceBase,
                  hwmBase,
                  cfg.performanceFeeBps,
                  cfg.treasuryPerfShareBps,
                )
              : { feeShares: 0n };

          const openPerfFeeSharesUi = fromBaseUnits(feeShares, 6);
          const openPerfFeeUsdc = fromBaseUnits(
            mulDivFloor(feeShares, vault.sharePriceBase, PRICE_SCALE),
            6,
          );

          const costBasisUsdc = sharesUi * hwm;
          const pnlUsdc = positionValueUsdc - costBasisUsdc;
          const pnlPct =
            hwm > 0 ? ((vault.sharePrice - hwm) / hwm) * 100 : 0;

          const canSettleNow =
            !isFeeExempt &&
            hasUserPosition &&
            lastSettledEpoch !== null &&
            nowEpoch > lastSettledEpoch;

          positions.push({
            vault,
            sharesBase,
            sharesUi,
            positionValueUsdcBase,
            positionValueUsdc,
            hasUserPosition,
            isFeeExempt,
            hwmBase,
            hwm,
            lastSettledEpoch,
            aboveHwm,
            pnlUsdc,
            pnlPct,
            openPerfFeeSharesBase: feeShares,
            openPerfFeeSharesUi,
            openPerfFeeUsdc,
            canSettleNow,
          });

          totalValueUsdc += positionValueUsdc;
          totalCostBasisUsdc += costBasisUsdc;
          totalOpenPerfFeeUsdc += openPerfFeeUsdc;
        }
      }

      const totalPnlUsdc = totalValueUsdc - totalCostBasisUsdc;
      const totalPnlPct =
        totalCostBasisUsdc > 0 ? (totalPnlUsdc / totalCostBasisUsdc) * 100 : 0;

      return {
        positions,
        createdVaults,
        totalValueUsdc,
        totalPnlUsdc,
        totalPnlPct,
        totalOpenPerfFeeUsdc,
        totalCreatorSharesBase,
        totalCreatorSharesUi: fromBaseUnits(totalCreatorSharesBase, 6),
        totalCreatorValueUsdc,
      };
    },
    staleTime: 10_000,
  });

  return {
    ...query,
    isLoading:
      Boolean(walletAddrStr) && (vaultsLoading || configLoading || query.isLoading),
  };
}
