"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useClient } from "@solana/react";
import { useConnectedWallet } from "@solana/kit-plugin-wallet/react";
import { TendCard, TendPanel } from "@/components/ui/TendCard";
import { PillButton } from "@/components/ui/PillButton";
import { TEND_ASSET_COLORS } from "@/components/ui/AllocationBar";
import { ModalHeader } from "@/components/ui/ModalHeader";
import { KeyValueRow } from "@/components/ui/KeyValueRow";
import { TxBanner } from "@/components/ui/TxBanner";
import { HeroPaydayChart } from "@/components/ui/HeroPaydayChart";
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

/** Bare, unboxed mini trend line for slim single-line vault rows. */
function MiniSparkline({
  points,
  strokeColor,
}: {
  points: readonly number[];
  strokeColor: string;
}) {
  if (points.length < 2) return null;
  const w = 112;
  const h = 32;
  const padX = 1;
  const padY = 3;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const coords = points
    .map((v, i) => {
      const x = padX + (i / (points.length - 1)) * (w - padX * 2);
      const y = h - padY - ((v - min) / span) * (h - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      fill="none"
      aria-hidden="true"
      className="overflow-visible"
    >
      <polyline
        points={coords}
        stroke={strokeColor}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function DiscoverPage() {
  const router = useRouter();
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
    amountBase > 0n &&
    !insufficientBalance &&
    !deposit.isPending;

  const modalDepositLabel = !connected
    ? "Connect wallet to deposit"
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
    <div className="w-full">
      {/* Full-width subtle purple intro band blended seamlessly with navbar */}
      <section className="w-full bg-[#211B24] border-b border-white/[0.06]">
        <div className="w-full max-w-[1440px] mx-auto px-6 lg:px-10 pt-12 pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_540px] gap-8 items-center">
            {/* Left: Pitch + 2-sided value loop + Creator CTA */}
            <div className="flex flex-col items-start">
              <h1 className="text-[28px] sm:text-[34px] font-semibold tracking-tight text-tend-text leading-[1.15]">
                Invest in creator-built 4-asset portfolios.
              </h1>
              <p className="mt-3 text-[15px] text-tend-muted max-w-xl leading-relaxed">
                Back crypto, stock, and RWA baskets on Solana in one click — or
                launch your own vault and earn{" "}
                <span className="text-tend-text font-medium">
                  8% of your investors&apos; new profits
                </span>{" "}
                every Thursday.
              </p>

              <div className="mt-5 flex flex-col gap-2.5 text-[15px] text-tend-muted leading-relaxed">
                <div className="flex items-baseline gap-2.5">
                  <span className="text-[13px] font-semibold text-tend-accent tabular-nums">
                    01
                  </span>
                  <span>
                    <strong className="font-medium text-tend-text">
                      Creator 4 baskets:
                    </strong>{" "}
                    Four approved crypto, stock, or commodity assets rebalanced
                    on-chain.
                  </span>
                </div>
                <div className="flex items-baseline gap-2.5">
                  <span className="text-[13px] font-semibold text-tend-accent tabular-nums">
                    02
                  </span>
                  <span>
                    <strong className="font-medium text-tend-text">
                      One-click deposit &amp; exit:
                    </strong>{" "}
                    Deposit USDC to split across all 4 assets; redeem in cash or
                    tokens anytime.
                  </span>
                </div>
                <div className="flex items-baseline gap-2.5">
                  <span className="text-[13px] font-semibold text-tend-accent tabular-nums">
                    03
                  </span>
                  <span>
                    <strong className="font-medium text-tend-text">
                      Win-only creator paydays:
                    </strong>{" "}
                    10% fee only above each investor&apos;s High-Water Mark —
                    80% goes straight to the creator in shares.
                  </span>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Link href="/create">
                  <PillButton
                    variant="secondary"
                    size="md"
                    className="border-tend-accent/60 text-tend-accent hover:bg-tend-accent/10"
                  >
                    Create a vault
                  </PillButton>
                </Link>
              </div>
            </div>

            {/* Right: Interactive Recharts HWM & Thursday Payday graphic */}
            <HeroPaydayChart />
          </div>
        </div>
      </section>

      {/* Main constrained Discover content */}
      <div className="w-full max-w-[1440px] mx-auto px-6 lg:px-10 pt-10 pb-16">
        {/* Theme filter pills (left) + Sort pills & Refresh (right) */}
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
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

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-tend-muted mr-1 hidden sm:inline">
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
                className={`inline-flex items-center rounded-full px-3.5 py-1.5 text-[13px] border transition cursor-pointer ${
                  active
                    ? "bg-tend-accent border-tend-accent font-semibold text-tend-ink"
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
            className="inline-flex items-center rounded-full bg-tend-chip border border-tend-border px-3.5 py-1.5 text-[13px] font-medium text-tend-muted hover:text-tend-text hover:bg-tend-chip-active transition cursor-pointer disabled:opacity-50"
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
        <div className="flex flex-col gap-2.5">
          {[0, 1, 2].map((i) => (
            <TendCard
              key={i}
              className="!rounded-[12px] h-[66px] px-5 animate-pulse flex items-center gap-6"
            >
              <div className="w-[220px] space-y-1.5">
                <div className="h-4 w-36 rounded bg-tend-panel" />
                <div className="h-3 w-24 rounded bg-tend-panel" />
              </div>
              <div className="hidden sm:grid flex-1 grid-cols-4 gap-2.5">
                {[0, 1, 2, 3].map((j) => (
                  <div
                    key={j}
                    className="h-10 rounded-full bg-tend-panel"
                  />
                ))}
              </div>
              <div className="h-8 w-24 rounded-full bg-tend-panel" />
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

      {/* Slim Single-Line Stacked Vault Rows */}
      {!isLoading && sortedVaults.length > 0 && (
        <div className="flex flex-col gap-2.5">
          {/* Column headers (desktop) */}
          <div className="hidden lg:grid lg:grid-cols-[190px_1fr_120px_100px_76px_86px_84px] items-center gap-4 xl:gap-5 px-5 pb-1 font-ui text-[11px] uppercase tracking-wider text-tend-axis">
            <span>Vault</span>
            <span>Assets</span>
            <div className="mx-auto w-[100px]">Trend</div>
            <span className="text-right">Share price</span>
            <span className="text-right">Return</span>
            <span className="text-right">TVL</span>
            <span className="text-right">Action</span>
          </div>

          {sortedVaults.map((vault) => {
            const displayReturnPct =
              Math.abs(vault.returnPct) < 0.05 ? 0 : vault.returnPct;
            const isPositive = displayReturnPct >= 0;
            return (
              <TendCard
                key={`row-${vault.address}`}
                role="link"
                tabIndex={0}
                onClick={() => router.push(`/vault/${vault.address}`)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    router.push(`/vault/${vault.address}`);
                  }
                }}
                className="!rounded-[12px] px-5 py-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[190px_1fr_120px_100px_76px_86px_84px] items-center gap-3 lg:gap-4 xl:gap-5 hover:border-tend-accent/45 hover:bg-[#21252C] transition cursor-pointer"
              >
                {/* Vault name + creator */}
                <div className="min-w-0 py-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[16px] font-semibold text-tend-text leading-tight truncate">
                      {vault.name}
                    </span>
                    {vault.hasRemovedAsset && (
                      <span
                        title="Contains removed asset"
                        className="h-2 w-2 shrink-0 rounded-full bg-tend-warn"
                      />
                    )}
                  </div>
                  <p className="mt-0.5 text-[12px] text-tend-muted truncate">
                    by{" "}
                    <span className="font-medium text-tend-creator">
                      {shortenAddress(vault.authority)}
                    </span>
                  </p>
                </div>

                {/* Full-width, full-height 4-slot rounded pill asset strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full self-stretch">
                  {vault.assets.map((asset) => (
                    <span
                      key={asset.mint}
                      className="flex h-full items-center justify-between gap-1.5 rounded-full bg-tend-panel border border-tend-border/75 px-3 py-2.5 text-[12px] leading-none min-w-0"
                    >
                      <span className="font-semibold text-tend-text truncate">
                        {asset.symbol}
                      </span>
                      <span className="font-medium text-tend-muted tabular-nums shrink-0">
                        {asset.weightPct}%
                      </span>
                    </span>
                  ))}
                </div>

                {/* Bare mini trend line centered between Assets & Share price, flush with TREND header */}
                <div className="flex items-center lg:justify-center">
                  <div className="w-[100px]">
                    <MiniSparkline
                      points={vault.chartPoints}
                      strokeColor={isPositive ? "#A6F26B" : "#F2C25B"}
                    />
                  </div>
                </div>

                {/* Share price */}
                <div className="lg:text-right">
                  <span className="text-[15px] font-semibold text-tend-text tabular-nums">
                    {vault.sharePrice.toFixed(3)}
                  </span>{" "}
                  <span className="text-[12px] text-tend-muted">USDC</span>
                </div>

                {/* Return % */}
                <div className="lg:text-right">
                  <span
                    className={`font-ui text-[15px] font-bold tabular-nums ${
                      isPositive ? "text-tend-accent" : "text-tend-warn"
                    }`}
                  >
                    {isPositive ? "+" : ""}
                    {displayReturnPct.toFixed(1)}%
                  </span>
                </div>

                {/* TVL */}
                <div className="lg:text-right">
                  <span className="text-[14px] font-medium text-tend-text tabular-nums">
                    {formatTvl(vault.tvlUsdc)}
                  </span>
                </div>

                {/* Quick Invest button (stops row navigation) */}
                <div className="flex lg:justify-end">
                  <PillButton
                    variant="primary"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      setAmountInput("100");
                      deposit.reset();
                      setInvestVaultAddr(vault.address);
                    }}
                  >
                    Invest
                  </PillButton>
                </div>
              </TendCard>
            );
          })}
        </div>
      )}
      </div>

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
