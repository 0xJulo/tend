"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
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
import { SegmentedTabs } from "@/components/ui/SegmentedTabs";
import { KeyValueRow } from "@/components/ui/KeyValueRow";
import { TxBanner } from "@/components/ui/TxBanner";
import { RedeemPanel } from "@/components/portfolio/RedeemPanel";
import type { AppClient } from "@/lib/solana/client";
import {
  useConfig,
  usePortfolio,
  useVaultDetail,
  useWalletUsdcBalance,
} from "@/hooks/useTendData";
import { useDeposit } from "@/hooks/useTendActions";
import {
  applySlippageFloor,
  calcDepositFee,
  calcSharesToMint,
  formatDurationShort,
  fromBaseUnits,
  toBaseUnits,
} from "@/lib/solana/math";
import { shortenAddress } from "@/lib/metadata/devnet";

const X_LABELS = ["Launch", "1W", "2W", "3W", "4W", "Today"] as const;
const RANGES = ["1W", "1M", "All"] as const;
const QUICK_AMOUNTS = [50, 100, 500, 1000] as const;

function formatRelativeTime(unixSec: number, nowSec: number): string {
  const diff = Math.max(0, nowSec - unixSec);
  if (diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  const days = Math.floor(diff / 86400);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

export default function VaultDetailPage() {
  const params = useParams<{ address: string }>();
  const vaultAddress = params?.address;

  const client = useClient<AppClient>();
  const connected = useConnectedWallet(client);
  const deposit = useDeposit();

  const {
    data: vault,
    isLoading,
    isError,
    error,
    refetch,
  } = useVaultDetail(vaultAddress);
  const { data: config } = useConfig();
  const { data: usdcBalance } = useWalletUsdcBalance(config?.usdcMint);
  const { data: portfolio } = usePortfolio();

  const vaultPosition =
    portfolio?.positions.find((p) => p.vault.address === vault?.address) ??
    null;

  const [range, setRange] = useState<(typeof RANGES)[number]>("All");
  const [mode, setMode] = useState<"invest" | "redeem">("invest");
  const [amountInput, setAmountInput] = useState("100");
  // Client-only clock to avoid SSR hydration mismatches on relative timestamps
  const [nowSec, setNowSec] = useState<number | null>(null);

  useEffect(() => {
    setNowSec(Math.floor(Date.now() / 1000));
    const timer = setInterval(
      () => setNowSec(Math.floor(Date.now() / 1000)),
      30_000,
    );
    return () => clearInterval(timer);
  }, []);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-[1622px] px-6 pt-6 pb-16">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_440px] gap-5 animate-pulse">
          <TendCard className="h-[740px] p-6" />
          <div className="flex flex-col gap-4">
            <TendCard className="h-[520px] p-6" />
            <TendCard className="h-[200px] p-6" />
          </div>
        </div>
      </div>
    );
  }

  if (isError || !vault) {
    return (
      <div className="mx-auto max-w-[1622px] px-6 pt-8 pb-16">
        <TendCard className="p-8 flex flex-col items-start gap-3">
          <p className="text-[20px] font-semibold text-tend-warn">
            Could not load vault on Devnet
          </p>
          <p className="text-[13px] text-tend-muted">
            {error instanceof Error
              ? error.message
              : `Vault ${vaultAddress ?? ""} was not found.`}
          </p>
          <div className="mt-2 flex items-center gap-2">
            <PillButton variant="secondary" size="sm" onClick={() => refetch()}>
              Retry
            </PillButton>
            <Link href="/">
              <PillButton variant="ghost" size="sm">
                Back to Discover
              </PillButton>
            </Link>
          </div>
        </TendCard>
      </div>
    );
  }

  // Live protocol settings from `Config`
  const depositFeeBps = config?.depositFeeBps ?? 50;
  const perfFeeBps = config?.performanceFeeBps ?? 1000;
  const treasuryShareBps = config?.treasuryPerfShareBps ?? 2000;
  const creatorSharePct = (10_000 - treasuryShareBps) / 100;
  const treasurySharePct = treasuryShareBps / 100;
  const cooldownSec = Number(config?.cooldown ?? 60n);

  const elapsedSinceRebalance =
    nowSec !== null ? Math.max(0, nowSec - vault.lastRebalanceSec) : cooldownSec;
  const cooldownRemaining = Math.max(0, cooldownSec - elapsedSinceRebalance);
  const cooldownReady = cooldownRemaining === 0;
  const lastRebalancedLabel =
    nowSec !== null
      ? formatRelativeTime(vault.lastRebalanceSec, nowSec)
      : "—";

  // Exact BigInt deposit preview
  const amountBase = toBaseUnits(amountInput, 6);
  const { depositFee, netDeposit } = calcDepositFee(amountBase, depositFeeBps);
  const estSharesBase = calcSharesToMint(
    netDeposit,
    vault.shareSupplyBase,
    vault.tvlUsdcCeilBase,
  );
  const minSharesBase = applySlippageFloor(estSharesBase, 50);

  const insufficientBalance =
    usdcBalance !== undefined && amountBase > usdcBalance.base;
  const canDeposit =
    Boolean(connected) &&
    !vault.hasRemovedAsset &&
    amountBase > 0n &&
    !insufficientBalance &&
    !deposit.isPending;

  const depositButtonLabel = !connected
    ? "Connect wallet to deposit"
    : vault.hasRemovedAsset
      ? "Vault has removed asset"
      : deposit.isPending
        ? "Confirming deposit…"
        : amountBase <= 0n
          ? "Enter a Test USDC amount"
          : insufficientBalance
            ? "Insufficient Test USDC balance"
            : `Deposit ${amountInput} Test USDC`;

  function handleAmountChange(next: string) {
    setAmountInput(next);
    if (deposit.data || deposit.error) deposit.reset();
  }

  function handleDeposit() {
    if (!canDeposit || !vault) return;
    deposit.mutate({
      vault,
      amountBase,
      minSharesOut: minSharesBase,
      config,
    });
  }

  const isPositive = vault.returnPct >= 0;
  const deltaPerShare = vault.sharePrice - 1.0;

  return (
    <div className="mx-auto max-w-[1622px] px-6 pt-3 pb-16">
      {/* Breadcrumb bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-[13px] text-tend-muted">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 font-medium text-tend-muted hover:text-tend-text transition"
        >
          <span aria-hidden="true">‹</span> Back to Discover
        </Link>
        <span>
          Vault #{vault.vaultId.toString()} · {shortenAddress(vault.address)} ·
          Token-2022 Non-Transferable
        </span>
      </div>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_440px] gap-5 items-start">
        {/* LEFT COLUMN */}
        <TendCard className="p-6 flex flex-col gap-5">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-[28px] font-semibold text-tend-text leading-tight">
                {vault.name}
              </h1>
              <p className="mt-1 text-[13px] text-tend-muted">
                Created by{" "}
                <span className="font-medium text-tend-creator">
                  {shortenAddress(vault.authority)}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Chip tone="active">Creator 4</Chip>
              <Chip tone="dot">Rebalanced {lastRebalancedLabel}</Chip>
              {vault.hasRemovedAsset && (
                <Chip tone="warning">Contains removed asset</Chip>
              )}
              {connected?.account.address === vault.authority && (
                <Link href={`/rebalance/${vault.address}`}>
                  <PillButton variant="secondary" size="sm">
                    Rebalance weights
                  </PillButton>
                </Link>
              )}
            </div>
          </div>

          {/* Creator Rebalance Holder Alert Banner (when published via /api/vault-meta) */}
          {vault.lastAlert && (
            <TendPanel className="px-4 py-3 border-tend-accent/40 bg-tend-accent/5 flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <div className="flex items-center gap-2.5">
                <span className="h-2 w-2 shrink-0 rounded-full bg-tend-accent" />
                <span className="text-tend-text">{vault.lastAlert.message}</span>
              </div>
              {vault.lastAlert.txSignature && (
                <a
                  href={`https://explorer.solana.com/tx/${vault.lastAlert.txSignature}?cluster=devnet`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[12px] font-medium text-tend-accent hover:underline underline-offset-2 shrink-0"
                >
                  View tx ↗
                </a>
              )}
            </TendPanel>
          )}

          {/* Inset Performance Chart Panel */}
          <TendPanel className="p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-[13px] text-tend-muted">Share price</p>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="font-ui text-[48px] font-bold tracking-[-0.02em] leading-none text-tend-text tabular-nums">
                    {vault.sharePrice.toFixed(3)}
                  </span>
                  <span className="text-[20px] font-semibold tracking-[0.04em] text-tend-muted">
                    USDC
                  </span>
                </div>
                <p className="mt-2 text-[13px] tabular-nums">
                  <span
                    className={`font-medium ${
                      isPositive ? "text-tend-accent" : "text-tend-warn"
                    }`}
                  >
                    {isPositive ? "↗ +" : "↘ "}
                    {deltaPerShare.toFixed(3)} ({isPositive ? "+" : ""}
                    {vault.returnPct.toFixed(2)}%)
                  </span>{" "}
                  <span className="text-tend-muted">since launch</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 pr-1 text-[12px] font-medium text-tend-muted">
                  <span className="h-2.5 w-2.5 rounded-full bg-tend-panel border-2 border-tend-accent" />
                  Creator rebalance
                </span>
                <Chip tone="warning">Mock chart</Chip>
                <div className="flex items-center gap-1">
                  {RANGES.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRange(r)}
                      className={`rounded-full px-3 py-1 text-[12px] font-medium border transition cursor-pointer ${
                        range === r
                          ? "bg-tend-chip-active border-tend-border text-tend-text"
                          : "bg-tend-chip border-tend-border text-tend-muted hover:text-tend-text"
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <SparklineChart
              points={vault.chartPoints}
              xLabels={X_LABELS}
              rebalanceIndices={[6, 12]}
              height={264}
              strokeColor={isPositive ? "#A6F26B" : "#F2C25B"}
            />
          </TendPanel>

          <hr className="border-tend-border/55" />

          {/* 4-Stat Strip (100% live Devnet) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <p className="text-[13px] text-tend-muted">Total invested</p>
              <p className="mt-1.5 text-[20px] font-semibold text-tend-text tabular-nums">
                $
                {vault.tvlUsdc.toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{" "}
                <span className="text-[13px] font-normal text-tend-muted">
                  USDC
                </span>
              </p>
            </div>
            <div>
              <p className="text-[13px] text-tend-muted">Shares issued</p>
              <p className="mt-1.5 text-[20px] font-semibold text-tend-text tabular-nums">
                {vault.shareSupplyUi.toLocaleString(undefined, {
                  maximumFractionDigits: 2,
                })}
              </p>
            </div>
            <div>
              <p className="text-[13px] text-tend-muted">Last rebalanced</p>
              <p className="mt-1.5 text-[20px] font-semibold text-tend-text">
                {lastRebalancedLabel}
              </p>
            </div>
            <div>
              <p className="text-[13px] text-tend-muted">Rebalance status</p>
              <p
                className={`mt-1.5 text-[20px] font-semibold tabular-nums ${
                  cooldownReady ? "text-tend-accent" : "text-tend-warn"
                }`}
              >
                {cooldownReady
                  ? "Ready"
                  : `${formatDurationShort(cooldownRemaining)} left`}{" "}
                <span className="text-[13px] font-normal text-tend-muted">
                  · {formatDurationShort(cooldownSec) || `${cooldownSec}s`}
                </span>
              </p>
            </div>
          </div>

          <hr className="border-tend-border/55" />

          {/* What's inside: 20-pill bar + 4 live asset breakdown tiles */}
          <div className="flex flex-col gap-3.5">
            <div className="flex items-center justify-between text-[13px]">
              <h2 className="text-[16px] font-semibold text-tend-text">
                What&apos;s inside
              </h2>
              <span className="text-tend-muted">
                Target weights set by the creator
              </span>
            </div>

            <AllocationBar
              weights={vault.assets.map((a) => a.weightBps)}
              size="md"
            />

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {vault.assets.map((asset, idx) => (
                <TendPanel
                  key={asset.mint}
                  className="px-3.5 py-3 flex items-center justify-between gap-2 rounded-[10px]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${TEND_ASSET_COLORS[idx]}`}
                    />
                    <div className="min-w-0">
                      <p className="text-[16px] font-semibold text-tend-text leading-tight">
                        {asset.symbol}
                      </p>
                      <p className="text-[12px] text-tend-muted truncate tabular-nums">
                        ${asset.priceUsdc.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[16px] font-semibold text-tend-text tabular-nums leading-tight">
                      {asset.weightPct}%
                    </p>
                    <p className="text-[13px] text-tend-muted tabular-nums">
                      $
                      {asset.valueUsdc.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </p>
                  </div>
                </TendPanel>
              ))}
            </div>
          </div>
        </TendCard>

        {/* RIGHT COLUMN: Invest/Redeem Ticket + Live Vault Terms */}
        <div className="flex flex-col gap-4">
          <TendCard className="p-6 flex flex-col gap-5">
            <SegmentedTabs
              options={[
                { value: "invest", label: "Invest" },
                { value: "redeem", label: "Redeem" },
              ]}
              value={mode}
              onChange={setMode}
            />

            {mode === "invest" ? (
              <>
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
                      onChange={(e) => handleAmountChange(e.target.value)}
                      className="w-full bg-transparent text-[28px] font-semibold text-tend-text outline-none tabular-nums disabled:opacity-60"
                      placeholder="0"
                    />
                    <span className="shrink-0 rounded-full bg-tend-chip border border-tend-border px-3 py-1.5 font-ui text-[13px] font-semibold text-tend-text">
                      Test USDC
                    </span>
                  </TendPanel>
                  <div className="grid grid-cols-5 gap-1.5">
                    {QUICK_AMOUNTS.map((amt) => {
                      const active = Number(amountInput) === amt;
                      return (
                        <button
                          key={amt}
                          type="button"
                          disabled={deposit.isPending}
                          onClick={() => handleAmountChange(String(amt))}
                          className={`rounded-full py-1.5 text-[12px] font-medium border transition cursor-pointer disabled:opacity-50 ${
                            active
                              ? "bg-tend-accent border-tend-accent text-tend-ink font-semibold"
                              : "bg-tend-chip border-tend-border text-tend-muted hover:text-tend-text"
                          }`}
                        >
                          ${amt >= 1000 ? "1,000" : amt}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      disabled={
                        deposit.isPending || !usdcBalance || usdcBalance.ui <= 0
                      }
                      onClick={() =>
                        usdcBalance &&
                        handleAmountChange(usdcBalance.ui.toFixed(2))
                      }
                      className="rounded-full py-1.5 text-[12px] font-medium bg-tend-chip border border-tend-border text-tend-muted hover:text-tend-text transition cursor-pointer disabled:opacity-40"
                    >
                      Max
                    </button>
                  </div>
                </div>

                {/* Live 2x2 Net Split Breakdown */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-[13px] text-tend-muted">
                    <span className="tabular-nums">
                      Net {fromBaseUnits(netDeposit).toFixed(2)} USDC splits
                      into
                    </span>
                    <span>4 assets</span>
                  </div>
                  <TendPanel className="grid grid-cols-2 divide-x divide-y divide-tend-border/60 overflow-hidden">
                    {vault.assets.map((asset, idx) => (
                      <div
                        key={asset.mint}
                        className="flex items-center justify-between px-3.5 py-2.5 text-[13px]"
                      >
                        <span className="inline-flex items-center gap-1.5 font-medium text-tend-text">
                          <span
                            className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[idx]}`}
                          />
                          {asset.symbol}
                        </span>
                        <span className="text-tend-muted tabular-nums">
                          {(
                            (fromBaseUnits(netDeposit) * asset.weightBps) /
                            10_000
                          ).toFixed(2)}{" "}
                          USDC
                        </span>
                      </div>
                    ))}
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
                      <span className="text-[16px] font-semibold text-tend-text">
                        You receive
                      </span>
                    }
                    value={
                      <span className="text-[20px] font-semibold">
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
                    onClick={handleDeposit}
                  >
                    {depositButtonLabel}
                  </PillButton>
                  <TxBanner
                    isPending={deposit.isPending}
                    signature={deposit.data?.signature}
                    error={deposit.error}
                    pendingLabel="Approve deposit in wallet & confirming on Devnet…"
                    successLabel={`Deposited ${fromBaseUnits(deposit.data?.amountBase ?? 0n).toFixed(2)} Test USDC`}
                    onDismiss={() => deposit.reset()}
                  />
                  <p className="text-[13px] text-tend-muted text-center">
                    Redeem any time for Test USDC or the four tokens
                  </p>
                </div>
              </>
            ) : vaultPosition ? (
              <RedeemPanel position={vaultPosition} config={config} />
            ) : (
              <div className="flex flex-col gap-4 py-2">
                <p className="text-[13px] text-tend-muted leading-relaxed">
                  {connected
                    ? `You don't hold any shares in ${vault.name} yet. Deposit Test USDC on the Invest tab to mint non-transferable vault shares.`
                    : "Connect your Devnet wallet to check your shares and redeem either in Test USDC or the 4 underlying tokens."}
                </p>
                <div className="flex flex-col gap-2">
                  <PillButton
                    variant="secondary"
                    size="md"
                    fullWidth
                    className="h-[46px]"
                    onClick={() => setMode("invest")}
                  >
                    Switch to Invest
                  </PillButton>
                  <Link href="/portfolio" className="w-full">
                    <PillButton variant="ghost" size="sm" fullWidth>
                      View full Portfolio
                    </PillButton>
                  </Link>
                </div>
              </div>
            )}
          </TendCard>

          {/* Card 2: Live Vault Terms & Fees from on-chain Config */}
          <TendCard className="p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-semibold text-tend-text">
                Vault terms &amp; fees
              </h2>
              <Chip tone="accent">Thursday Payday</Chip>
            </div>
            <hr className="border-tend-border/55" />
            <div className="flex flex-col gap-3">
              <KeyValueRow
                label="Deposit fee"
                value={`${(depositFeeBps / 100).toFixed(2)}% to Tend treasury`}
              />
              <KeyValueRow
                label="Performance fee"
                value={`${(perfFeeBps / 100).toFixed(0)}% on profit above HWM`}
              />
              <KeyValueRow
                label="Profit fee split"
                value={`${creatorSharePct.toFixed(0)}% creator · ${treasurySharePct.toFixed(0)}% Tend`}
              />
              <KeyValueRow label="Fee settlement" value="Thursdays 00:00 UTC" />
              <KeyValueRow
                label="Share token"
                value="Non-transferable (Token-2022)"
              />
            </div>
          </TendCard>
        </div>
      </div>
    </div>
  );
}
