"use client";

import { useEffect, useMemo, useState } from "react";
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
import { KeyValueRow } from "@/components/ui/KeyValueRow";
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
import { EPOCH_SECONDS } from "@/generated/constants/tend";
import {
  formatDurationShort,
  secondsUntilNextThursday,
} from "@/lib/solana/math";
import { shortenAddress } from "@/lib/metadata/devnet";

function formatEpochUtc(epoch: bigint): string {
  const ms = Number(epoch * EPOCH_SECONDS) * 1000;
  return new Date(ms).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

export default function PortfolioPage() {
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
  const treasurySplitPct = treasuryShareBps / 100;
  const cooldownSec = Number(config?.cooldown ?? 60n);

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
      <div className="w-full max-w-[1440px] mx-auto px-6 lg:px-10 pt-4 pb-16 flex flex-col gap-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <TendCard key={i} className="h-[118px] p-5" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_460px] gap-5">
          <TendCard className="h-[420px] p-6" />
          <TendCard className="h-[420px] p-6" />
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
  const latestSettledEpoch = portfolio.positions.reduce<bigint | null>(
    (acc, pos) => {
      if (pos.lastSettledEpoch === null) return acc;
      if (acc === null || pos.lastSettledEpoch > acc) {
        return pos.lastSettledEpoch;
      }
      return acc;
    },
    null,
  );

  const firstRedeemableCreated = portfolio.createdVaults.find(
    (c) => c.creatorSharesBase > 0n,
  );

  return (
    <div className="w-full max-w-[1440px] mx-auto px-6 lg:px-10 pt-4 pb-16 flex flex-col gap-6">
      {/* Top 4-KPI Summary Strip (100% live Devnet) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <TendCard className="p-5 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-tend-muted">Portfolio value</span>
            <Chip tone="active">
              {portfolio.positions.length}{" "}
              {portfolio.positions.length === 1 ? "active" : "active"}
            </Chip>
          </div>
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
        </TendCard>

        <TendCard className="p-5 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-tend-muted">
              Next Thursday Payday
            </span>
            <Chip tone="accent">Weekly</Chip>
          </div>
          <p className="text-[30px] font-semibold text-tend-text tabular-nums leading-tight">
            {countdownLabel}
          </p>
          <p className="text-[12px] text-tend-muted tabular-nums">
            Thu 00:00 UTC · Est. open fee ~$
            {portfolio.totalOpenPerfFeeUsdc.toFixed(2)}
          </p>
        </TendCard>

        <TendCard className="p-5 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-tend-muted">
              Creator fee shares
            </span>
            <Chip tone="accent">Fee-exempt</Chip>
          </div>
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
        </TendCard>

        <TendCard className="p-5 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-tend-muted">
              Wallet Test USDC
            </span>
            <Chip tone="default">Devnet</Chip>
          </div>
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
        </TendCard>
      </div>

      {/* Main 2-column body */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_460px] gap-5 items-start">
        {/* LEFT COLUMN: Positions + Created by you */}
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab("investments")}
                className={`inline-flex items-center rounded-full px-4 py-1.5 font-ui text-[13px] border transition cursor-pointer ${
                  activeTab === "investments"
                    ? "bg-tend-accent border-tend-accent font-semibold text-tend-ink"
                    : "bg-tend-chip border-tend-border font-medium text-tend-muted hover:text-tend-text"
                }`}
              >
                Your investments ({portfolio.positions.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("created")}
                className={`inline-flex items-center rounded-full px-4 py-1.5 font-ui text-[13px] border transition cursor-pointer ${
                  activeTab === "created"
                    ? "bg-tend-accent border-tend-accent font-semibold text-tend-ink"
                    : "bg-tend-chip border-tend-border font-medium text-tend-muted hover:text-tend-text"
                }`}
              >
                Created by you ({portfolio.createdVaults.length})
              </button>
            </div>
            <span className="text-[12px] text-tend-muted">
              Token-2022 Non-Transferable shares · HWM tracked per vault
            </span>
          </div>

          {activeTab === "investments" ? (
            portfolio.positions.length === 0 ? (
              <TendCard className="p-10 text-center flex flex-col items-center gap-3">
                <p className="text-[20px] font-semibold text-tend-text">
                  No vault positions yet
                </p>
                <p className="text-[14px] text-tend-muted max-w-md">
                  Deposit Test USDC into any Creator 4 vault on Discover to mint
                  non-transferable shares and track your personal High-Water
                  Mark here.
                </p>
                <Link href="/" className="mt-2">
                  <PillButton variant="primary" size="md">
                    Browse Creator 4 vaults
                  </PillButton>
                </Link>
              </TendCard>
            ) : (
              portfolio.positions.map((pos) => (
                <TendCard
                  key={pos.vault.address}
                  className="p-5 flex flex-col gap-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-[22px] font-semibold text-tend-text leading-tight">
                          {pos.vault.name}
                        </h2>
                        <Chip
                          tone={
                            pos.isFeeExempt
                              ? "accent"
                              : pos.aboveHwm
                                ? "dot"
                                : "default"
                          }
                        >
                          {pos.isFeeExempt
                            ? "Fee-exempt · 0% fee"
                            : pos.aboveHwm
                              ? "Above HWM · Settles Thu"
                              : "At / below HWM · 0% fee"}
                        </Chip>
                        {pos.vault.hasRemovedAsset && (
                          <Chip tone="warning">Removed asset</Chip>
                        )}
                      </div>
                      <p className="mt-1 text-[13px] text-tend-muted">
                        Created by{" "}
                        <span className="font-medium text-tend-creator">
                          {shortenAddress(pos.vault.authority)}
                        </span>
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <Link href={`/vault/${pos.vault.address}`}>
                        <PillButton variant="secondary" size="sm">
                          View vault
                        </PillButton>
                      </Link>
                      <PillButton
                        variant="primary"
                        size="sm"
                        onClick={() => setRedeemSnapshot(pos)}
                      >
                        Redeem
                      </PillButton>
                    </div>
                  </div>

                  {/* 5-stat inset row */}
                  <TendPanel className="grid grid-cols-2 sm:grid-cols-5 gap-3 px-4 py-3.5">
                    <div>
                      <p className="text-[12px] text-tend-muted">
                        Your position
                      </p>
                      <p className="mt-0.5 text-[15px] font-semibold text-tend-text tabular-nums">
                        $
                        {pos.positionValueUsdc.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                      <p className="font-ui text-[11px] text-tend-axis tabular-nums">
                        {pos.sharesUi.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{" "}
                        shares
                      </p>
                    </div>
                    <div>
                      <p className="text-[12px] text-tend-muted">Share price</p>
                      <p className="mt-0.5 text-[15px] font-semibold text-tend-text tabular-nums">
                        {pos.vault.sharePrice.toFixed(3)} USDC
                      </p>
                      <p className="font-ui text-[11px] text-tend-axis">
                        Current NAV
                      </p>
                    </div>
                    <div>
                      <p className="text-[12px] text-tend-muted">
                        Personal HWM
                      </p>
                      <p className="mt-0.5 text-[15px] font-semibold text-tend-text tabular-nums">
                        {pos.isFeeExempt
                          ? "Exempt"
                          : `${pos.hwm.toFixed(3)} USDC`}
                      </p>
                      <p className="font-ui text-[11px] text-tend-axis">
                        {pos.isFeeExempt
                          ? "Creator / Treasury"
                          : "Weighted entry"}
                      </p>
                    </div>
                    <div>
                      <p className="text-[12px] text-tend-muted">
                        Unrealised P&amp;L
                      </p>
                      <p
                        className={`mt-0.5 text-[15px] font-semibold tabular-nums ${
                          pos.pnlUsdc >= 0
                            ? "text-tend-accent"
                            : "text-tend-muted"
                        }`}
                      >
                        {pos.pnlUsdc >= 0 ? "+" : "-"}$
                        {Math.abs(pos.pnlUsdc).toFixed(2)} (
                        {pos.pnlPct >= 0 ? "+" : ""}
                        {pos.pnlPct.toFixed(1)}%)
                      </p>
                      <p className="font-ui text-[11px] text-tend-axis">
                        Since HWM
                      </p>
                    </div>
                    <div>
                      <p className="text-[12px] text-tend-muted">
                        Open perf fee ({(perfFeeBps / 100).toFixed(0)}%)
                      </p>
                      <p
                        className={`mt-0.5 text-[15px] font-semibold tabular-nums ${
                          pos.openPerfFeeUsdc > 0
                            ? "text-tend-warn"
                            : "text-tend-accent"
                        }`}
                      >
                        {pos.openPerfFeeUsdc > 0
                          ? `$${pos.openPerfFeeUsdc.toFixed(2)} (${pos.openPerfFeeSharesUi.toFixed(2)} sh)`
                          : pos.isFeeExempt
                            ? "$0.00 (exempt)"
                            : "$0.00 (protected)"}
                      </p>
                      <p className="font-ui text-[11px] text-tend-axis">
                        On profit &gt; HWM
                      </p>
                    </div>
                  </TendPanel>

                  {/* Allocation bar + inline legend */}
                  <div className="flex flex-col gap-2">
                    <AllocationBar
                      weights={pos.vault.assets.map((a) => a.weightBps)}
                      size="sm"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                      {pos.vault.assets.map((asset, idx) => (
                        <span
                          key={asset.mint}
                          className="inline-flex items-center gap-1.5"
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[idx]}`}
                          />
                          <span className="font-medium text-tend-text">
                            {asset.symbol}
                          </span>
                          <span className="text-tend-muted tabular-nums">
                            {asset.weightPct}%
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                </TendCard>
              ))
            )
          ) : portfolio.createdVaults.length === 0 ? (
            <TendCard className="p-10 text-center flex flex-col items-center gap-3">
              <p className="text-[20px] font-semibold text-tend-text">
                You haven&apos;t created a vault yet
              </p>
              <p className="text-[14px] text-tend-muted max-w-md">
                Launch a Creator 4 vault with any four approved Devnet assets
                and earn {creatorSplitPct.toFixed(0)}% of the performance fee on
                investor profits above HWM.
              </p>
              <Link href="/create" className="mt-2">
                <PillButton variant="primary" size="md">
                  Create a vault
                </PillButton>
              </Link>
            </TendCard>
          ) : (
            portfolio.createdVaults.map((entry) => {
              const elapsed =
                nowSec !== null
                  ? Math.max(0, nowSec - entry.vault.lastRebalanceSec)
                  : cooldownSec;
              const ready = elapsed >= cooldownSec;
              return (
                <TendCard
                  key={entry.vault.address}
                  className="px-5 py-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[17px] font-semibold text-tend-text">
                        {entry.vault.name}
                      </h3>
                      <Chip tone="active">Created by you</Chip>
                      <Chip tone={ready ? "dot" : "warning"}>
                        {ready
                          ? "Rebalance ready"
                          : `${formatDurationShort(cooldownSec - elapsed)} cooldown`}
                      </Chip>
                    </div>
                    <p className="mt-1 text-[13px] text-tend-muted tabular-nums">
                      TVL ${entry.vault.tvlUsdc.toFixed(2)} USDC · Your creator
                      shares: {entry.creatorSharesUi.toFixed(2)} ($
                      {entry.creatorSharesValueUsdc.toFixed(2)})
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link href={`/rebalance/${entry.vault.address}`}>
                      <PillButton variant="secondary" size="sm">
                        Rebalance weights
                      </PillButton>
                    </Link>
                    {entry.creatorSharesBase > 0n && (
                      <PillButton
                        variant="secondary"
                        size="sm"
                        className="border-tend-accent text-tend-accent"
                        onClick={() => {
                          const match = portfolio.positions.find(
                            (p) => p.vault.address === entry.vault.address,
                          );
                          if (match) setRedeemSnapshot(match);
                        }}
                      >
                        Redeem fees (0%)
                      </PillButton>
                    )}
                  </div>
                </TendCard>
              );
            })
          )}
        </div>

        {/* RIGHT COLUMN: Thursday Payday + Creator Earnings */}
        <div className="flex flex-col gap-4">
          <TendCard className="p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold text-tend-text">
                Thursday Payday
              </h2>
              <Chip tone="accent">Thu 00:00 UTC</Chip>
            </div>

            <TendPanel className="p-4 flex flex-col gap-2.5">
              <KeyValueRow
                label="Next settlement"
                value={countdownLabel}
                tone="accent"
              />
              <KeyValueRow
                label="Last settled epoch"
                value={
                  latestSettledEpoch !== null
                    ? `${formatEpochUtc(latestSettledEpoch)} · 00:00 UTC`
                    : "No positions yet"
                }
                tone="muted"
              />
            </TendPanel>

            <div className="flex flex-col gap-2.5">
              {portfolio.positions.length === 0 ? (
                <KeyValueRow
                  label="Open performance fees"
                  value="$0.00"
                  tone="muted"
                />
              ) : (
                portfolio.positions.map((pos) => (
                  <KeyValueRow
                    key={pos.vault.address}
                    label={`${pos.vault.name} (${
                      pos.isFeeExempt
                        ? "exempt"
                        : pos.aboveHwm
                          ? "above HWM"
                          : "at/below HWM"
                    })`}
                    value={
                      pos.openPerfFeeSharesBase > 0n
                        ? `${pos.openPerfFeeSharesUi.toFixed(2)} sh (~$${pos.openPerfFeeUsdc.toFixed(2)})`
                        : "0 sh ($0.00)"
                    }
                    tone={
                      pos.openPerfFeeSharesBase > 0n ? "warning" : "accent"
                    }
                  />
                ))
              )}
              <KeyValueRow
                label="Fee split (if profitable)"
                value={`${creatorSplitPct.toFixed(0)}% creator · ${treasurySplitPct.toFixed(0)}% Tend`}
                tone="muted"
              />
            </div>

            <p className="text-[12px] text-tend-muted leading-relaxed">
              Settled in shares via Token-2022 Permanent Delegate. Underlying
              vault assets never move, and losses are never charged.
            </p>

            {settleablePositions.length > 0 ? (
              <div className="flex flex-col gap-2">
                {settleablePositions.map((pos) => (
                  <PillButton
                    key={pos.vault.address}
                    variant="secondary"
                    size="sm"
                    fullWidth
                    disabled={settle.isPending}
                    onClick={() =>
                      settle.mutate({ vault: pos.vault, config })
                    }
                  >
                    {settle.isPending
                      ? "Settling…"
                      : `Settle ${pos.vault.name} now`}
                  </PillButton>
                ))}
              </div>
            ) : (
              <PillButton variant="ghost" size="sm" fullWidth disabled>
                {portfolio.positions.length > 0
                  ? "Already settled for this epoch"
                  : "No positions to settle"}
              </PillButton>
            )}

            <TxBanner
              isPending={settle.isPending}
              signature={settle.data?.signature}
              error={settle.error}
              pendingLabel="Settling Thursday Payday epoch on Devnet…"
              successLabel="Thursday Payday epoch settled"
              onDismiss={() => settle.reset()}
            />
          </TendCard>

          <TendCard className="p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold text-tend-text">
                Creator earnings
              </h2>
              <Chip tone="accent">0% perf fee</Chip>
            </div>

            {portfolio.createdVaults.length > 0 ? (
              <>
                <TendPanel className="p-4 flex flex-col gap-2.5">
                  {portfolio.createdVaults.map((entry) => (
                    <KeyValueRow
                      key={entry.vault.address}
                      label={
                        <span className="font-semibold text-tend-text">
                          {entry.vault.name}
                        </span>
                      }
                      value={`${entry.creatorSharesUi.toFixed(2)} shares`}
                      tone="accent"
                    />
                  ))}
                  <KeyValueRow
                    label="Current redeemable value"
                    value={`$${portfolio.totalCreatorValueUsdc.toFixed(2)} USDC`}
                  />
                  <KeyValueRow
                    label="Redemption exemption"
                    value="Creator wallet (0% fee)"
                    tone="muted"
                  />
                </TendPanel>

                {firstRedeemableCreated && (
                  <PillButton
                    variant="secondary"
                    size="md"
                    fullWidth
                    onClick={() => {
                      const match = portfolio.positions.find(
                        (p) =>
                          p.vault.address ===
                          firstRedeemableCreated.vault.address,
                      );
                      if (match) setRedeemSnapshot(match);
                    }}
                  >
                    Redeem creator shares for Test USDC or tokens
                  </PillButton>
                )}
              </>
            ) : (
              <>
                <p className="text-[13px] text-tend-muted leading-relaxed">
                  You don&apos;t own any Creator 4 vaults with this wallet yet.
                  Create one to earn {creatorSplitPct.toFixed(0)}% of the
                  performance fee whenever investors profit above their HWM.
                </p>
                <Link href="/create" className="w-full">
                  <PillButton variant="secondary" size="md" fullWidth>
                    Create a Creator 4 vault
                  </PillButton>
                </Link>
              </>
            )}
          </TendCard>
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
