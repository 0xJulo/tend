"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useClient } from "@solana/react";
import { useConnectedWallet } from "@solana/kit-plugin-wallet/react";
import { TendCard } from "@/components/ui/TendCard";
import { PillButton } from "@/components/ui/PillButton";
import { Chip } from "@/components/ui/Chip";
import { ModalHeader } from "@/components/ui/ModalHeader";
import { TxBanner } from "@/components/ui/TxBanner";
import { RedeemPanel } from "@/components/portfolio/RedeemPanel";
import type { AppClient } from "@/lib/solana/client";
import {
  useConfig,
  usePortfolio,
  useWalletUsdcBalance,
  type PortfolioPosition,
} from "@/hooks/useTendData";
import { useSettlePosition } from "@/hooks/useTendActions";
import {
  formatDurationShort,
  secondsUntilNextThursday,
} from "@/lib/solana/math";

const EXPOSURE_BAR_COLORS = [
  "bg-tend-green-1",
  "bg-tend-green-2",
  "bg-tend-green-3",
  "bg-tend-green-4",
  "bg-tend-creator",
  "bg-tend-warn",
] as const;

export default function PortfolioPage() {
  const router = useRouter();
  const client = useClient<AppClient>();
  const connected = useConnectedWallet(client);
  const { data: config } = useConfig();
  const { data: usdcBalance } = useWalletUsdcBalance(config?.usdcMint);
  const {
    data: portfolio,
    isLoading,
    isError,
    error,
    refetch,
  } = usePortfolio();
  const settle = useSettlePosition();

  const [activeTab, setActiveTab] = useState<"investments" | "created">(
    "investments",
  );
  const [redeemSnapshot, setRedeemSnapshot] =
    useState<PortfolioPosition | null>(null);
  // Client-only clock for live Thursday Payday countdown
  const [nowSec, setNowSec] = useState<number | null>(null);

  useEffect(() => {
    setNowSec(Math.floor(Date.now() / 1000));
    const timer = setInterval(
      () => setNowSec(Math.floor(Date.now() / 1000)),
      30_000,
    );
    return () => clearInterval(timer);
  }, []);

  // Stay synced with live shares while keeping the modal open (with the Explorer
  // confirmation banner) even after a 100% Max redeem brings shares to 0.
  const redeemPosition: PortfolioPosition | null = useMemo(() => {
    if (!redeemSnapshot) return null;
    const live = portfolio?.positions.find(
      (p) => p.vault.address === redeemSnapshot.vault.address,
    );
    if (live) return live;
    return {
      ...redeemSnapshot,
      sharesBase: 0n,
      sharesUi: 0,
      positionValueUsdcBase: 0n,
      positionValueUsdc: 0,
    };
  }, [portfolio, redeemSnapshot]);

  const countdownLabel =
    nowSec !== null
      ? formatDurationShort(secondsUntilNextThursday(nowSec))
      : "—";

  const perfFeeBps = config?.performanceFeeBps ?? 1000;
  const treasuryShareBps = config?.treasuryPerfShareBps ?? 2000;
  const creatorSplitPct = (10_000 - treasuryShareBps) / 100;
  const cooldownSec = Number(config?.cooldown ?? 60n);

  // Aggregate underlying crypto & RWA exposure across all held vaults
  const exposures = useMemo(() => {
    if (!portfolio || portfolio.positions.length === 0) return [];
    const byMint = new Map<
      string,
      {
        mint: string;
        symbol: string;
        valueUsdc: number;
        tokenAmountUi: number;
        vaultCount: number;
      }
    >();

    for (const pos of portfolio.positions) {
      if (pos.vault.shareSupplyBase === 0n) continue;
      const shareFraction =
        Number(pos.sharesBase) / Number(pos.vault.shareSupplyBase);
      for (const asset of pos.vault.assets) {
        const valueUsdc = asset.valueUsdc * shareFraction;
        const tokenAmountUi = asset.balanceUi * shareFraction;
        const existing = byMint.get(asset.mint);
        if (existing) {
          existing.valueUsdc += valueUsdc;
          existing.tokenAmountUi += tokenAmountUi;
          existing.vaultCount += 1;
        } else {
          byMint.set(asset.mint, {
            mint: asset.mint,
            symbol: asset.symbol,
            valueUsdc,
            tokenAmountUi,
            vaultCount: 1,
          });
        }
      }
    }

    const total = Array.from(byMint.values()).reduce(
      (sum, item) => sum + item.valueUsdc,
      0,
    );
    return Array.from(byMint.values())
      .map((item) => ({
        ...item,
        pct: total > 0 ? (item.valueUsdc / total) * 100 : 0,
      }))
      .sort((a, b) => b.valueUsdc - a.valueUsdc);
  }, [portfolio]);

  // Disconnected wallet gate
  if (!connected) {
    return (
      <div className="w-full max-w-[1440px] mx-auto px-6 lg:px-10 pt-8 pb-16">
        <TendCard className="p-10 flex flex-col items-center text-center gap-4">
          <Chip tone="active">Solana Devnet</Chip>
          <h1 className="text-[28px] font-semibold text-tend-text leading-tight">
            Connect your wallet to view your portfolio
          </h1>
          <p className="text-[14px] text-tend-muted max-w-md leading-relaxed">
            Once connected, Tend reads your Token-2022 non-transferable vault
            shares, personal High-Water Marks, and creator earnings straight
            from Devnet.
          </p>
          <Link href="/" className="mt-2">
            <PillButton variant="secondary" size="md">
              Explore Creator 4 vaults
            </PillButton>
          </Link>
        </TendCard>
      </div>
    );
  }

  if (isLoading || !portfolio) {
    return (
      <div className="w-full animate-pulse">
        <section className="w-full bg-[#211B24] border-b border-white/[0.06]">
          <div className="w-full max-w-[1440px] mx-auto px-6 lg:px-10 pt-7 pb-12">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-[106px] rounded-[12px] bg-tend-card/75 border border-white/[0.08] px-4 py-3.5"
                />
              ))}
            </div>
          </div>
        </section>
        <div className="w-full max-w-[1440px] mx-auto px-6 lg:px-10 pt-10 pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_420px] gap-6">
            <TendCard className="h-[420px] p-6" />
            <TendCard className="h-[420px] p-6" />
          </div>
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="w-full max-w-[1440px] mx-auto px-6 lg:px-10 pt-8 pb-16">
        <TendCard className="p-8 flex flex-col items-start gap-3">
          <p className="text-[20px] font-semibold text-tend-warn">
            Could not load portfolio from Devnet
          </p>
          <p className="text-[13px] text-tend-muted">
            {error instanceof Error ? error.message : "RPC request failed."}
          </p>
          <PillButton variant="secondary" size="sm" onClick={() => refetch()}>
            Retry
          </PillButton>
        </TendCard>
      </div>
    );
  }

  const settleablePositions = portfolio.positions.filter((p) => p.canSettleNow);

  return (
    <div className="w-full">
      {/* Full-width seamless purple KPI band matching Discover intro */}
      <section className="w-full bg-[#211B24] border-b border-white/[0.06]">
        <div className="w-full max-w-[1440px] mx-auto px-6 lg:px-10 pt-7 pb-12">
          {/* Top 4-KPI Summary Strip (100% live Devnet) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-[12px] bg-tend-card/75 border border-white/[0.08] px-4 py-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[13px] text-tend-muted">
                  Portfolio value
                </span>
                <Chip tone="active">
                  {portfolio.positions.length} active
                </Chip>
              </div>
              <div className="flex flex-col gap-0.5">
                <p className="text-[30px] font-semibold text-tend-text tabular-nums leading-tight">
                  $
                  {portfolio.totalValueUsdc.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{" "}
                  <span className="text-[13px] font-normal text-tend-muted">
                    USDC
                  </span>
                </p>
                <p
                  className={`text-[12px] tabular-nums ${
                    portfolio.totalPnlUsdc >= 0
                      ? "text-tend-accent"
                      : "text-tend-muted"
                  }`}
                >
                  {portfolio.positions.length > 0
                    ? `${portfolio.totalPnlUsdc >= 0 ? "↗ +" : "↘ -"}$${Math.abs(portfolio.totalPnlUsdc).toFixed(2)} (${portfolio.totalPnlPct >= 0 ? "+" : ""}${portfolio.totalPnlPct.toFixed(1)}%) vs HWM`
                    : "No active vault shares yet"}
                </p>
              </div>
            </div>

            <div className="rounded-[12px] bg-tend-card/75 border border-white/[0.08] px-4 py-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] text-tend-muted">
                  Next Thursday Payday
                </span>
                {settleablePositions.length > 0 ? (
                  <button
                    type="button"
                    disabled={settle.isPending}
                    onClick={() =>
                      settle.mutate({
                        vault: settleablePositions[0].vault,
                        config,
                      })
                    }
                    className="inline-flex items-center rounded-full bg-tend-accent px-2.5 py-0.5 text-[11px] font-semibold text-tend-ink hover:brightness-105 transition cursor-pointer disabled:opacity-50"
                  >
                    {settle.isPending
                      ? "Settling…"
                      : `Settle (${settleablePositions.length})`}
                  </button>
                ) : (
                  <Chip tone="accent">Weekly</Chip>
                )}
              </div>
              <div className="flex flex-col gap-0.5">
                <p className="text-[30px] font-semibold text-tend-text tabular-nums leading-tight">
                  {countdownLabel}
                </p>
                <p className="text-[12px] text-tend-muted tabular-nums">
                  Thu 00:00 UTC · Est. open fee ~$
                  {portfolio.totalOpenPerfFeeUsdc.toFixed(2)}
                </p>
              </div>
              <TxBanner
                isPending={settle.isPending}
                signature={settle.data?.signature}
                error={settle.error}
                pendingLabel="Settling Thursday Payday…"
                successLabel="Thursday Payday settled"
                onDismiss={() => settle.reset()}
              />
            </div>

            <div className="rounded-[12px] bg-tend-card/75 border border-white/[0.08] px-4 py-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[13px] text-tend-muted">
                  Creator fee shares
                </span>
                <Chip tone="accent">Fee-exempt</Chip>
              </div>
              <div className="flex flex-col gap-0.5">
                <p className="text-[30px] font-semibold text-tend-text tabular-nums leading-tight">
                  $
                  {portfolio.totalCreatorValueUsdc.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{" "}
                  <span className="text-[13px] font-normal text-tend-muted">
                    USDC
                  </span>
                </p>
                <p className="text-[12px] text-tend-accent tabular-nums">
                  {portfolio.createdVaults.length > 0
                    ? `${portfolio.totalCreatorSharesUi.toFixed(2)} shares · 0% perf fee on redeem`
                    : "Launch a Creator 4 vault to earn fees"}
                </p>
              </div>
            </div>

            <div className="rounded-[12px] bg-tend-card/75 border border-white/[0.08] px-4 py-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[13px] text-tend-muted">
                  Wallet Test USDC
                </span>
                <Chip tone="default">Devnet</Chip>
              </div>
              <div className="flex flex-col gap-0.5">
                <p className="text-[30px] font-semibold text-tend-text tabular-nums leading-tight">
                  $
                  {(usdcBalance?.ui ?? 0).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{" "}
                  <span className="text-[13px] font-normal text-tend-muted">
                    Test USDC
                  </span>
                </p>
                <p className="text-[12px] text-tend-muted">
                  Available on Devnet to invest
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main 2-column body */}
      <div className="w-full max-w-[1440px] mx-auto px-6 lg:px-10 pt-10 pb-16">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_420px] gap-6 items-start">
        {/* LEFT COLUMN: Positions + Created by you */}
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("investments")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] border transition cursor-pointer ${
                activeTab === "investments"
                  ? "bg-tend-accent border-tend-accent font-semibold text-tend-ink"
                  : "bg-tend-chip border-tend-border text-tend-muted hover:text-tend-text"
              }`}
            >
              <span>Your investments</span>
              <span
                className={`text-[11px] tabular-nums ${
                  activeTab === "investments"
                    ? "text-tend-ink/75"
                    : "text-tend-axis"
                }`}
              >
                {portfolio.positions.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("created")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] border transition cursor-pointer ${
                activeTab === "created"
                  ? "bg-tend-accent border-tend-accent font-semibold text-tend-ink"
                  : "bg-tend-chip border-tend-border text-tend-muted hover:text-tend-text"
              }`}
            >
              <span>Created by you</span>
              <span
                className={`text-[11px] tabular-nums ${
                  activeTab === "created"
                    ? "text-tend-ink/75"
                    : "text-tend-axis"
                }`}
              >
                {portfolio.createdVaults.length}
              </span>
            </button>
          </div>

          {activeTab === "investments" ? (
            portfolio.positions.length === 0 ? (
              <TendCard className="!rounded-[12px] p-10 text-center flex flex-col items-center gap-3">
                <p className="text-[18px] font-semibold text-tend-text">
                  No vault positions yet
                </p>
                <p className="text-[13px] text-tend-muted max-w-md">
                  Deposit Test USDC into any Creator 4 vault on Discover to
                  start tracking your holdings here.
                </p>
                <Link href="/" className="mt-1">
                  <PillButton variant="primary" size="md">
                    Browse Creator 4 vaults
                  </PillButton>
                </Link>
              </TendCard>
            ) : (
              <div className="flex flex-col gap-2.5">
                {/* Column headers (matching Discover) */}
                <div className="hidden md:grid md:grid-cols-[1fr_112px_116px_108px_86px_88px] items-center gap-4 px-5 pb-1 font-ui text-[11px] uppercase tracking-wider text-tend-axis">
                  <span>Vault</span>
                  <span className="text-right">Position</span>
                  <span className="text-right">Price / HWM</span>
                  <span className="text-right">P&amp;L</span>
                  <span className="text-right">
                    Fee ({(perfFeeBps / 100).toFixed(0)}%)
                  </span>
                  <span className="text-right">Action</span>
                </div>

                {portfolio.positions.map((pos) => {
                  const displayPnlUsdc =
                    Math.abs(pos.pnlUsdc) < 0.005 ? 0 : pos.pnlUsdc;
                  const displayPnlPct =
                    Math.abs(pos.pnlPct) < 0.05 ? 0 : pos.pnlPct;
                  const isPositive = displayPnlUsdc >= 0;
                  return (
                    <TendCard
                      key={pos.vault.address}
                      role="link"
                      tabIndex={0}
                      onClick={() => router.push(`/vault/${pos.vault.address}`)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          router.push(`/vault/${pos.vault.address}`);
                        }
                      }}
                      className="!rounded-[12px] px-5 py-3.5 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-[1fr_112px_116px_108px_86px_88px] items-center gap-3 md:gap-4 hover:border-tend-accent/45 hover:bg-[#21252C] transition cursor-pointer"
                    >
                      {/* Vault name + compact assets & creator */}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[16px] font-semibold text-tend-text leading-tight truncate">
                            {pos.vault.name}
                          </span>
                          {pos.vault.hasRemovedAsset && (
                            <span
                              title="Contains removed asset"
                              className="h-2 w-2 shrink-0 rounded-full bg-tend-warn"
                            />
                          )}
                        </div>
                        <p className="mt-1 text-[12px] text-tend-muted truncate">
                          {pos.vault.assets.map((a) => a.symbol).join(" · ")}
                        </p>
                      </div>

                      {/* Position value + shares */}
                      <div className="md:text-right tabular-nums">
                        <p className="text-[15px] font-semibold text-tend-text leading-tight">
                          $
                          {pos.positionValueUsdc.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </p>
                        <p className="mt-0.5 text-[12px] text-tend-muted">
                          {pos.sharesUi.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{" "}
                          sh
                        </p>
                      </div>

                      {/* Share price + HWM */}
                      <div className="md:text-right tabular-nums">
                        <p className="text-[14px] font-medium text-tend-text leading-tight">
                          {pos.vault.sharePrice.toFixed(3)}{" "}
                          <span className="text-[11px] text-tend-muted">
                            USDC
                          </span>
                        </p>
                        <p className="mt-0.5 text-[12px] text-tend-muted">
                          {pos.isFeeExempt
                            ? "Fee-exempt"
                            : `HWM ${pos.hwm.toFixed(3)}`}
                        </p>
                      </div>

                      {/* P&L */}
                      <div className="md:text-right tabular-nums">
                        <p
                          className={`text-[14px] font-semibold leading-tight ${
                            isPositive ? "text-tend-accent" : "text-tend-warn"
                          }`}
                        >
                          {isPositive ? "+" : "-"}$
                          {Math.abs(displayPnlUsdc).toFixed(2)}
                        </p>
                        <p
                          className={`mt-0.5 font-ui text-[12px] font-medium ${
                            isPositive ? "text-tend-accent/85" : "text-tend-warn/85"
                          }`}
                        >
                          {isPositive ? "+" : ""}
                          {displayPnlPct.toFixed(1)}%
                        </p>
                      </div>

                      {/* Open perf fee */}
                      <div className="md:text-right tabular-nums">
                        <p
                          className={`text-[14px] font-medium leading-tight ${
                            pos.openPerfFeeUsdc > 0
                              ? "text-tend-warn"
                              : "text-tend-text"
                          }`}
                        >
                          ${pos.openPerfFeeUsdc.toFixed(2)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-tend-axis">
                          {pos.isFeeExempt
                            ? "Exempt"
                            : pos.aboveHwm
                              ? "Above HWM"
                              : "Protected"}
                        </p>
                      </div>

                      {/* Redeem action */}
                      <div className="flex md:justify-end">
                        <PillButton
                          variant="primary"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setRedeemSnapshot(pos);
                          }}
                        >
                          Redeem
                        </PillButton>
                      </div>
                    </TendCard>
                  );
                })}
              </div>
            )
          ) : portfolio.createdVaults.length === 0 ? (
            <TendCard className="!rounded-[12px] p-10 text-center flex flex-col items-center gap-3">
              <p className="text-[18px] font-semibold text-tend-text">
                You haven&apos;t created a vault yet
              </p>
              <p className="text-[13px] text-tend-muted max-w-md">
                Launch a Creator 4 vault with any four approved Devnet assets
                and earn {creatorSplitPct.toFixed(0)}% of the performance fee on
                investor profits above HWM.
              </p>
              <Link href="/create" className="mt-1">
                <PillButton variant="primary" size="md">
                  Create a vault
                </PillButton>
              </Link>
            </TendCard>
          ) : (
            <div className="flex flex-col gap-2.5">
              {/* Column headers for Created by you */}
              <div className="hidden md:grid md:grid-cols-[1fr_110px_140px_190px] items-center gap-4 px-5 pb-1 font-ui text-[11px] uppercase tracking-wider text-tend-axis">
                <span>Vault</span>
                <span className="text-right">TVL</span>
                <span className="text-right">Creator shares</span>
                <span className="text-right">Actions</span>
              </div>

              {portfolio.createdVaults.map((entry) => {
                const elapsed =
                  nowSec !== null
                    ? Math.max(0, nowSec - entry.vault.lastRebalanceSec)
                    : cooldownSec;
                const ready = elapsed >= cooldownSec;
                return (
                  <TendCard
                    key={entry.vault.address}
                    role="link"
                    tabIndex={0}
                    onClick={() => router.push(`/vault/${entry.vault.address}`)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        router.push(`/vault/${entry.vault.address}`);
                      }
                    }}
                    className="!rounded-[12px] px-5 py-3.5 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-[1fr_110px_140px_190px] items-center gap-3 md:gap-4 hover:border-tend-accent/45 hover:bg-[#21252C] transition cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[16px] font-semibold text-tend-text leading-tight truncate">
                          {entry.vault.name}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium shrink-0 ${
                            ready
                              ? "bg-tend-accent/15 text-tend-accent"
                              : "bg-tend-warn-bg text-tend-warn"
                          }`}
                        >
                          {ready
                            ? "Ready"
                            : formatDurationShort(cooldownSec - elapsed)}
                        </span>
                      </div>
                      <p className="mt-1 text-[12px] text-tend-muted truncate">
                        {entry.vault.assets.map((a) => a.symbol).join(" · ")}
                      </p>
                    </div>

                    <div className="md:text-right tabular-nums">
                      <p className="text-[15px] font-semibold text-tend-text leading-tight">
                        $
                        {entry.vault.tvlUsdc.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                      <p className="mt-0.5 text-[12px] text-tend-muted">USDC</p>
                    </div>

                    <div className="md:text-right tabular-nums">
                      <p className="text-[15px] font-semibold text-tend-text leading-tight">
                        $
                        {entry.creatorSharesValueUsdc.toLocaleString(
                          undefined,
                          {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          },
                        )}
                      </p>
                      <p className="mt-0.5 text-[12px] text-tend-muted">
                        {entry.creatorSharesUi.toFixed(2)} sh · 0% fee
                      </p>
                    </div>

                    <div
                      className="flex items-center md:justify-end gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Link href={`/rebalance/${entry.vault.address}`}>
                        <PillButton variant="secondary" size="sm">
                          Rebalance
                        </PillButton>
                      </Link>
                      {entry.creatorSharesBase > 0n && (
                        <PillButton
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            const match = portfolio.positions.find(
                              (p) => p.vault.address === entry.vault.address,
                            );
                            if (match) setRedeemSnapshot(match);
                          }}
                        >
                          Redeem
                        </PillButton>
                      )}
                    </div>
                  </TendCard>
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Combined Asset Exposure + Quiet Thursday Payday Footer */}
        <div className="lg:sticky lg:top-[104px]">
          <TendCard className="p-6 flex flex-col gap-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-[16px] font-semibold text-tend-text">
                  Your asset exposure
                </h2>
                <p className="mt-0.5 text-[12px] text-tend-muted">
                  Combined holdings across all your vaults
                </p>
              </div>
              {exposures.length > 0 && (
                <span className="text-[12px] text-tend-muted tabular-nums shrink-0">
                  {exposures.length}{" "}
                  {exposures.length === 1 ? "asset" : "assets"}
                </span>
              )}
            </div>

            {exposures.length === 0 ? (
              <div className="rounded-[12px] bg-tend-panel/60 border border-tend-border/60 p-5 text-center flex flex-col items-center gap-3">
                <p className="text-[13px] text-tend-muted leading-relaxed">
                  Invest in a vault to see your combined crypto &amp; RWA
                  breakdown here.
                </p>
                <Link href="/">
                  <PillButton variant="secondary" size="sm">
                    Explore vaults
                  </PillButton>
                </Link>
              </div>
            ) : (
              <div className="flex flex-col gap-3.5">
                {exposures.map((item, idx) => {
                  const barColor =
                    EXPOSURE_BAR_COLORS[idx % EXPOSURE_BAR_COLORS.length];
                  return (
                    <div key={item.mint} className="flex flex-col gap-1.5">
                      <div className="flex items-baseline justify-between gap-2 text-[13px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`h-2 w-2 rounded-full shrink-0 ${barColor}`}
                          />
                          <span className="font-semibold text-tend-text truncate">
                            {item.symbol}
                          </span>
                          {item.vaultCount > 1 && (
                            <span className="text-[11px] text-tend-axis shrink-0">
                              {item.vaultCount} vaults
                            </span>
                          )}
                        </div>
                        <div className="flex items-baseline gap-2.5 shrink-0 tabular-nums">
                          <span className="font-semibold text-tend-text">
                            $
                            {item.valueUsdc.toLocaleString(undefined, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </span>
                          <span className="text-[12px] text-tend-muted w-11 text-right">
                            {item.pct.toFixed(1)}%
                          </span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-tend-panel">
                        <div
                          className={`h-full rounded-full ${barColor}`}
                          style={{
                            width: `${Math.max(2, Math.min(100, item.pct))}%`,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </TendCard>
        </div>
      </div>
      </div>

      {/* Live Redeem Modal (IX-06 Cash / IX-07 4 Tokens) */}
      {redeemPosition && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-tend-ink/80 backdrop-blur-sm p-4"
          onClick={() => setRedeemSnapshot(null)}
        >
          <TendCard
            className="w-full max-w-[580px] p-6 border-tend-border flex flex-col gap-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <ModalHeader
              title={`Redeem from ${redeemPosition.vault.name}`}
              subtitle="Burn non-transferable shares for Test USDC or the 4 underlying tokens"
              onClose={() => setRedeemSnapshot(null)}
            />
            <RedeemPanel position={redeemPosition} config={config} />
          </TendCard>
        </div>
      )}
    </div>
  );
}
