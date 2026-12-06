"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useClient } from "@solana/react";
import { useConnectedWallet } from "@solana/kit-plugin-wallet/react";
import { TendCard, TendPanel } from "@/components/ui/TendCard";
import { PillButton } from "@/components/ui/PillButton";
import { Chip } from "@/components/ui/Chip";
import {
  AllocationBar,
  TEND_ASSET_COLORS,
} from "@/components/ui/AllocationBar";
import { SparklineChart } from "@/components/ui/SparklineChart";
import { ModalHeader } from "@/components/ui/ModalHeader";
import { KeyValueRow } from "@/components/ui/KeyValueRow";
import { TxBanner } from "@/components/ui/TxBanner";
import type { AppClient } from "@/lib/solana/client";
import {
  useConfig,
  useVaults,
  useWalletUsdcBalance,
  type EnrichedVault,
} from "@/hooks/useTendData";
import { useDeposit } from "@/hooks/useTendActions";
import {
  applySlippageFloor,
  calcDepositFee,
  calcSharesToMint,
  fromBaseUnits,
  toBaseUnits,
} from "@/lib/solana/math";
import { getTokenMeta, shortenAddress } from "@/lib/metadata/devnet";

const X_LABELS = ["Launch", "1W", "2W", "3W", "4W", "Now"] as const;
const RANGES = ["1W", "1M", "All"] as const;
const QUICK_AMOUNTS = [50, 100, 500, 1000] as const;
type SortMode = "all" | "return" | "tvl";
type ThemeFilter = "all" | "crypto" | "rwa" | "remixes";

function isRwaVault(vault: EnrichedVault): boolean {
  return vault.assets.some(
    (a) => getTokenMeta(a.mint, a.decimals).category !== "Crypto",
  );
}

function formatTvl(usdc: number): string {
  if (usdc >= 1_000_000) return `$${(usdc / 1_000_000).toFixed(2)}M`;
  if (usdc >= 1_000) return `$${(usdc / 1_000).toFixed(1)}K`;
  return `$${usdc.toFixed(2)}`;
}

export default function DiscoverPage() {
  const client = useClient<AppClient>();
  const connected = useConnectedWallet(client);
  const deposit = useDeposit();

  const {
    data: vaults,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useVaults();
  const { data: config } = useConfig();
  const { data: usdcBalance } = useWalletUsdcBalance(config?.usdcMint);

  const [theme, setTheme] = useState<ThemeFilter>("all");
  const [sortBy, setSortBy] = useState<SortMode>("all");
  const [selectedRange, setSelectedRange] =
    useState<(typeof RANGES)[number]>("All");
  const [investVaultAddr, setInvestVaultAddr] = useState<string | null>(null);
  const [amountInput, setAmountInput] = useState("100");

  const investVault = useMemo(
    () => vaults?.find((v) => v.address === investVaultAddr) ?? null,
    [vaults, investVaultAddr],
  );

  const themeCounts = useMemo(() => {
    const list = vaults ?? [];
    let crypto = 0;
    let rwa = 0;
    let remixes = 0;
    for (const v of list) {
      if (isRwaVault(v)) rwa += 1;
      else crypto += 1;
      if (v.remixedFrom) remixes += 1;
    }
    return { all: list.length, crypto, rwa, remixes };
  }, [vaults]);

  const sortedVaults = useMemo(() => {
    if (!vaults) return [];
    const filtered = vaults.filter((v) => {
      if (theme === "crypto") return !isRwaVault(v);
      if (theme === "rwa") return isRwaVault(v);
      if (theme === "remixes") return Boolean(v.remixedFrom);
      return true;
    });
    const copy = [...filtered];
    if (sortBy === "return") return copy.sort((a, b) => b.returnPct - a.returnPct);
    if (sortBy === "tvl") return copy.sort((a, b) => b.tvlUsdc - a.tvlUsdc);
    return copy;
  }, [vaults, theme, sortBy]);

  // Exact BigInt preview math mirroring `programs/tend/src/math.rs`
  const depositFeeBps = config?.depositFeeBps ?? 50;
  const amountBase = toBaseUnits(amountInput, 6);
  const { depositFee, netDeposit } = calcDepositFee(amountBase, depositFeeBps);
  const estSharesBase = investVault
    ? calcSharesToMint(
        netDeposit,
        investVault.shareSupplyBase,
        investVault.tvlUsdcCeilBase,
      )
    : 0n;
  const minSharesBase = applySlippageFloor(estSharesBase, 50);

  const insufficientBalance =
    usdcBalance !== undefined && amountBase > usdcBalance.base;
  const canDeposit =
    Boolean(connected) &&
    Boolean(investVault) &&
    !investVault?.hasRemovedAsset &&
    amountBase > 0n &&
    !insufficientBalance &&
    !deposit.isPending;

  const modalDepositLabel = !connected
    ? "Connect wallet to deposit"
    : investVault?.hasRemovedAsset
      ? "Vault has removed asset"
      : deposit.isPending
        ? "Confirming deposit…"
        : amountBase <= 0n
          ? "Enter a Test USDC amount"
          : insufficientBalance
            ? "Insufficient Test USDC balance"
            : `Deposit ${amountInput} Test USDC`;

  function closeInvestModal() {
    if (deposit.isPending) return;
    setInvestVaultAddr(null);
    deposit.reset();
  }

  function handleModalAmountChange(next: string) {
    setAmountInput(next);
    if (deposit.data || deposit.error) deposit.reset();
  }

  function handleModalDeposit() {
    if (!canDeposit || !investVault) return;
    deposit.mutate({
      vault: investVault,
      amountBase,
      minSharesOut: minSharesBase,
      config,
    });
  }

  return (
    <div className="w-full px-6 lg:px-10 pt-5 pb-16">
      {/* Theme filter pills (left) + Sort pills & Refresh (right) */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { key: "all", label: "All", count: themeCounts.all },
              { key: "crypto", label: "Crypto", count: themeCounts.crypto },
              {
                key: "rwa",
                label: "RWA & Stocks",
                count: themeCounts.rwa,
              },
              {
                key: "remixes",
                label: "Remixes",
                count: themeCounts.remixes,
              },
            ] as const
          ).map((chip) => {
            const active = theme === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => setTheme(chip.key)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] border transition cursor-pointer ${
                  active
                    ? "bg-tend-accent border-tend-accent font-semibold text-tend-ink"
                    : "bg-tend-chip border-tend-border text-tend-muted hover:text-tend-text"
                }`}
              >
                <span>{chip.label}</span>
                {vaults && (
                  <span
                    className={`text-[11px] tabular-nums ${
                      active ? "text-tend-ink/75" : "text-tend-axis"
                    }`}
                  >
                    {chip.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[12px] text-tend-muted mr-1 hidden sm:inline">
            Sort:
          </span>
          {(
            [
              { key: "all", label: "Featured" },
              { key: "return", label: "Top return" },
              { key: "tvl", label: "Highest TVL" },
            ] as const
          ).map((tab) => {
            const active = sortBy === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setSortBy(tab.key)}
                className={`inline-flex items-center rounded-full px-3 py-1 text-[12px] border transition cursor-pointer ${
                  active
                    ? "bg-tend-chip-active border-tend-border font-medium text-tend-text"
                    : "bg-tend-chip border-tend-border text-tend-muted hover:text-tend-text"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="ml-1 rounded-full bg-tend-chip border border-tend-border px-3 py-1 text-[12px] font-medium text-tend-text hover:bg-tend-chip-active transition cursor-pointer disabled:opacity-50"
          >
            {isFetching ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {/* Error state */}
      {isError && (
        <TendCard className="p-6 mb-5 flex flex-wrap items-center justify-between gap-4 border-tend-warn/40">
          <div>
            <p className="text-[16px] font-semibold text-tend-warn">
              Couldn&apos;t load vaults from Solana Devnet
            </p>
            <p className="mt-1 text-[13px] text-tend-muted">
              {error instanceof Error ? error.message : "RPC request failed."}
            </p>
          </div>
          <PillButton variant="secondary" size="sm" onClick={() => refetch()}>
            Retry
          </PillButton>
        </TendCard>
      )}

      {/* Loading skeletons */}
      {isLoading && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {[0, 1].map((i) => (
            <TendCard
              key={i}
              className="p-[18px] h-[396px] animate-pulse flex flex-col justify-between"
            >
              <div className="flex gap-5 flex-1">
                <div className="w-[205px] flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="h-7 w-36 rounded bg-tend-panel" />
                    <div className="h-4 w-28 rounded bg-tend-panel" />
                  </div>
                  <div className="h-12 w-32 rounded bg-tend-panel" />
                  <div className="space-y-2">
                    <div className="h-10 w-full rounded-full bg-tend-panel" />
                    <div className="h-10 w-full rounded-full bg-tend-panel" />
                  </div>
                </div>
                <div className="flex-1 rounded-[12px] bg-tend-panel" />
              </div>
              <div className="mt-5 h-3.5 w-full rounded-full bg-tend-panel" />
            </TendCard>
          ))}
        </div>
      )}

      {/* Empty state */}
      {!isLoading && !isError && sortedVaults.length === 0 && (
        <TendCard className="p-10 text-center flex flex-col items-center gap-3">
          <p className="text-[20px] font-semibold text-tend-text">
            {theme === "all"
              ? "No Creator 4 vaults found on Devnet yet"
              : theme === "remixes"
                ? "No remixed vaults yet"
                : `No ${theme === "rwa" ? "RWA & Stocks" : "Crypto"} vaults yet`}
          </p>
          <p className="text-[14px] text-tend-muted max-w-md">
            {theme === "remixes"
              ? "Open any vault and click Remix to fork its 4-asset thesis into your own spin."
              : "Launch a Creator 4 vault with any four approved Crypto or RWA assets."}
          </p>
          <div className="mt-2 flex items-center gap-2.5">
            {theme !== "all" && (
              <PillButton
                variant="secondary"
                size="md"
                onClick={() => setTheme("all")}
              >
                Show all vaults
              </PillButton>
            )}
            <Link href="/create">
              <PillButton variant="primary" size="md">
                Create a vault
              </PillButton>
            </Link>
          </div>
        </TendCard>
      )}

      {/* 2-Column Live Creator 4 Vault Grid */}
      {!isLoading && sortedVaults.length > 0 && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {sortedVaults.map((vault) => {
            const isPositive = vault.returnPct >= 0;
            return (
              <TendCard
                key={vault.address}
                className="p-[18px] flex flex-col gap-5"
              >
                <div className="flex flex-col sm:flex-row gap-5">
                  {/* Left column */}
                  <div className="flex sm:w-[205px] shrink-0 flex-col justify-between gap-5">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={`/vault/${vault.address}`}
                          className="text-[28px] font-semibold text-tend-text leading-tight hover:text-tend-accent transition"
                        >
                          {vault.name}
                        </Link>
                      </div>
                      <p className="mt-1 text-[13px] text-tend-muted">
                        Created by{" "}
                        <span className="font-medium text-tend-creator">
                          {shortenAddress(vault.authority)}
                        </span>
                      </p>
                      {vault.hasRemovedAsset && (
                        <div className="mt-2">
                          <Chip tone="warning">Contains removed asset</Chip>
                        </div>
                      )}
                    </div>

                    <div>
                      <p
                        className={`font-ui text-[44px] font-bold tracking-[-0.02em] leading-none tabular-nums ${
                          isPositive ? "text-tend-accent" : "text-tend-warn"
                        }`}
                      >
                        {isPositive ? "+" : ""}
                        {vault.returnPct.toFixed(1)}%
                      </p>
                      <p className="mt-2 text-[13px] text-tend-muted">
                        Return since launch
                      </p>
                    </div>

                    <div className="flex flex-col gap-2">
                      <PillButton
                        variant="primary"
                        size="md"
                        fullWidth
                        className="h-10"
                        onClick={() => {
                          setAmountInput("100");
                          deposit.reset();
                          setInvestVaultAddr(vault.address);
                        }}
                      >
                        Invest
                      </PillButton>
                      <Link href={`/vault/${vault.address}`} className="w-full">
                        <PillButton
                          variant="secondary"
                          size="md"
                          fullWidth
                          className="h-10"
                        >
                          View vault
                        </PillButton>
                      </Link>
                    </div>
                  </div>

                  {/* Right inset Performance panel */}
                  <TendPanel className="flex-1 min-w-0 p-4 flex flex-col justify-between gap-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-baseline gap-5">
                        <div>
                          <p className="text-[20px] font-semibold tracking-[0.02em] text-tend-text tabular-nums leading-tight">
                            {vault.sharePrice.toFixed(3)} USDC
                          </p>
                          <p className="text-[13px] text-tend-muted mt-0.5">
                            Share price
                          </p>
                        </div>
                        <div>
                          <p className="text-[16px] font-semibold text-tend-text tabular-nums leading-tight">
                            {formatTvl(vault.tvlUsdc)}
                          </p>
                          <p className="text-[13px] text-tend-muted mt-0.5">
                            TVL
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        {RANGES.map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setSelectedRange(r)}
                            className={`rounded-full px-2.5 py-1 text-[12px] font-medium border transition cursor-pointer ${
                              selectedRange === r
                                ? "bg-tend-chip-active border-tend-border text-tend-text"
                                : "bg-tend-chip border-tend-border text-tend-muted hover:text-tend-text"
                            }`}
                          >
                            {r}
                          </button>
                        ))}
                      </div>
                    </div>

                    <SparklineChart
                      points={vault.chartPoints}
                      xLabels={X_LABELS}
                      height={178}
                      strokeColor={isPositive ? "#A6F26B" : "#F2C25B"}
                    />
                  </TendPanel>
                </div>

                {/* Bottom: Monotonic 20-pill allocation bar + live 4-asset legend */}
                <div className="flex flex-col gap-3 px-1">
                  <AllocationBar
                    weights={vault.assets.map((a) => a.weightBps)}
                    size="md"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
                    {vault.assets.map((asset, idx) => (
                      <div
                        key={asset.mint}
                        className="inline-flex items-center gap-1.5"
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[idx]}`}
                        />
                        <span className="font-semibold text-tend-text">
                          {asset.symbol}
                        </span>
                        <span className="text-tend-muted tabular-nums">
                          {asset.weightPct}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </TendCard>
            );
          })}
        </div>
      )}

      {/* Quick-Invest Modal with live Config fee + BigInt share preview */}
      {investVault && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-tend-ink/80 backdrop-blur-sm p-4"
          onClick={closeInvestModal}
        >
          <TendCard
            className="w-full max-w-[560px] p-6 border-tend-border flex flex-col gap-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <ModalHeader
              title={`Invest in ${investVault.name}`}
              subtitle="Deposit Test USDC. Net funds split across the 4 assets at target weights."
              onClose={closeInvestModal}
            />

            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between text-[13px] text-tend-muted">
                <span>How much?</span>
                <span className="tabular-nums">
                  Balance:{" "}
                  {usdcBalance !== undefined
                    ? `${usdcBalance.ui.toLocaleString(undefined, { maximumFractionDigits: 2 })} Test USDC`
                    : "—"}
                </span>
              </div>
              <TendPanel className="flex items-center justify-between px-4 py-3">
                <input
                  type="number"
                  min="0"
                  step="any"
                  disabled={deposit.isPending}
                  value={amountInput}
                  onChange={(e) => handleModalAmountChange(e.target.value)}
                  className="w-full bg-transparent text-[28px] font-semibold text-tend-text outline-none tabular-nums disabled:opacity-60"
                  placeholder="0"
                />
                <span className="shrink-0 rounded-full bg-tend-chip border border-tend-border px-3 py-1.5 font-ui text-[13px] font-semibold text-tend-text">
                  Test USDC
                </span>
              </TendPanel>
              <div className="flex items-center gap-2">
                {QUICK_AMOUNTS.map((amt) => {
                  const active = Number(amountInput) === amt;
                  return (
                    <button
                      key={amt}
                      type="button"
                      disabled={deposit.isPending}
                      onClick={() => handleModalAmountChange(String(amt))}
                      className={`flex-1 rounded-full py-1.5 text-[12px] font-medium border transition cursor-pointer disabled:opacity-50 ${
                        active
                          ? "bg-tend-accent border-tend-accent text-tend-ink font-semibold"
                          : "bg-tend-chip border-tend-border text-tend-muted hover:text-tend-text"
                      }`}
                    >
                      ${amt.toLocaleString()}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-[13px] text-tend-muted">
                <span className="tabular-nums">
                  Net {fromBaseUnits(netDeposit).toFixed(2)} USDC splits into
                </span>
                <span>{(depositFeeBps / 100).toFixed(2)}% deposit fee</span>
              </div>
              <TendPanel className="grid grid-cols-2 divide-x divide-y divide-tend-border/60 overflow-hidden">
                {investVault.assets.map((asset, idx) => {
                  const sliceUsdc =
                    (fromBaseUnits(netDeposit) * asset.weightBps) / 10_000;
                  return (
                    <div
                      key={asset.mint}
                      className="flex items-center justify-between px-3.5 py-2.5 text-[13px]"
                    >
                      <span className="inline-flex items-center gap-2 font-medium text-tend-text">
                        <span
                          className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[idx]}`}
                        />
                        {asset.symbol}
                      </span>
                      <span className="text-tend-muted tabular-nums">
                        {sliceUsdc.toFixed(2)} USDC ({asset.weightPct}%)
                      </span>
                    </div>
                  );
                })}
              </TendPanel>
            </div>

            <div className="flex flex-col gap-2">
              <KeyValueRow
                label={`Deposit fee (${(depositFeeBps / 100).toFixed(2)}%)`}
                value={`${fromBaseUnits(depositFee).toFixed(2)} USDC`}
                tone="muted"
              />
              <KeyValueRow
                label={
                  <span className="text-[15px] font-semibold text-tend-text">
                    You receive
                  </span>
                }
                value={
                  <span className="text-[18px] font-semibold">
                    ≈ {fromBaseUnits(estSharesBase).toFixed(2)} shares
                  </span>
                }
                tone="accent"
              />
              <KeyValueRow
                label="Minimum (0.5% slippage)"
                value={`${fromBaseUnits(minSharesBase).toFixed(2)} shares`}
                tone="muted"
              />
            </div>

            <div className="flex flex-col items-center gap-2.5">
              <PillButton
                variant="primary"
                size="md"
                fullWidth
                className="h-[46px]"
                disabled={!canDeposit}
                onClick={handleModalDeposit}
              >
                {modalDepositLabel}
              </PillButton>
              <TxBanner
                isPending={deposit.isPending}
                signature={deposit.data?.signature}
                error={deposit.error}
                pendingLabel="Approve deposit in wallet & confirming on Devnet…"
                successLabel={`Deposited ${fromBaseUnits(deposit.data?.amountBase ?? 0n).toFixed(2)} Test USDC into ${investVault.name}`}
                onDismiss={() => deposit.reset()}
              />
              <div className="flex w-full items-center justify-between text-[12px] text-tend-muted pt-0.5">
                <span>Non-transferable shares · Redeem any time</span>
                <Link
                  href={`/vault/${investVault.address}`}
                  className="font-medium text-tend-text hover:text-tend-accent transition"
                >
                  Full vault page ›
                </Link>
              </div>
            </div>
          </TendCard>
        </div>
      )}
    </div>
  );
}
