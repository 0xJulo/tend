"use client";

import { Suspense, useEffect, useState } from "react";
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
  TEND_ASSET_HEX,
} from "@/components/ui/AllocationBar";
import { KeyValueRow } from "@/components/ui/KeyValueRow";
import { TxBanner } from "@/components/ui/TxBanner";
import type { AppClient } from "@/lib/solana/client";
import { useConfig, useVaultDetail } from "@/hooks/useTendData";
import { useRebalance } from "@/hooks/useTendActions";
import { formatDurationShort } from "@/lib/solana/math";
import { shortenAddress } from "@/lib/metadata/devnet";

function formatRelativeTime(unixSec: number, nowSec: number): string {
  const diff = Math.max(0, nowSec - unixSec);
  if (diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  const days = Math.floor(diff / 86400);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

function RebalanceVaultSkeleton() {
  return (
    <div className="w-full max-w-[1440px] mx-auto px-6 lg:px-10 pt-6 pb-16">
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_420px] gap-6 animate-pulse">
        <TendCard className="h-[640px] p-6" />
        <div className="flex flex-col gap-4">
          <TendCard className="h-[340px] p-6" />
          <TendCard className="h-[260px] p-6" />
        </div>
      </div>
    </div>
  );
}

function RebalanceVaultContent() {
  const params = useParams<{ address: string }>();
  const vaultAddress = params?.address;

  const client = useClient<AppClient>();
  const connected = useConnectedWallet(client);
  const {
    data: vault,
    isLoading,
    isError,
    error,
    refetch,
  } = useVaultDetail(vaultAddress);
  const { data: config } = useConfig();
  const rebalance = useRebalance();

  const [newWeights, setNewWeights] = useState<number[]>([25, 25, 25, 25]);
  const [initializedFor, setInitializedFor] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState<number | null>(null);

  useEffect(() => {
    setNowSec(Math.floor(Date.now() / 1000));
    const timer = setInterval(
      () => setNowSec(Math.floor(Date.now() / 1000)),
      5_000,
    );
    return () => clearInterval(timer);
  }, []);

  // Sync slider initial weights from live on-chain vault weights once loaded
  useEffect(() => {
    if (vault && initializedFor !== vault.address) {
      setNewWeights(vault.assets.map((a) => Math.round(a.weightBps / 100)));
      setInitializedFor(vault.address);
    }
  }, [vault, initializedFor]);

  if (isLoading) {
    return <RebalanceVaultSkeleton />;
  }

  if (isError || !vault) {
    return (
      <div className="w-full max-w-[1440px] mx-auto px-6 lg:px-10 pt-8 pb-16">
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
            <Link href="/portfolio">
              <PillButton variant="ghost" size="sm">
                Back to Portfolio
              </PillButton>
            </Link>
          </div>
        </TendCard>
      </div>
    );
  }

  const currentPcts = vault.assets.map((a) => Math.round(a.weightBps / 100));
  const totalWeight = newWeights.reduce((a, b) => a + b, 0);
  const weightsValid = totalWeight === 100 && newWeights.every((w) => w > 0);
  const weightsChanged = newWeights.some((w, i) => w !== currentPcts[i]);

  const cooldownSec = Number(config?.cooldown ?? 60n);
  const cooldownLabel = formatDurationShort(cooldownSec) || `${cooldownSec}s`;
  const elapsed =
    nowSec !== null ? Math.max(0, nowSec - vault.lastRebalanceSec) : cooldownSec;
  const cooldownRemaining = Math.max(0, cooldownSec - elapsed);
  const cooldownReady = cooldownRemaining === 0;
  const lastRebalancedLabel =
    nowSec !== null
      ? formatRelativeTime(vault.lastRebalanceSec, nowSec)
      : "—";

  const isCreator =
    Boolean(connected) && connected?.account.address === vault.authority;

  const canConfirm =
    isCreator &&
    cooldownReady &&
    weightsValid &&
    weightsChanged &&
    !rebalance.isPending;

  const swaps = vault.assets.map((asset, i) => {
    const currentPct = currentPcts[i];
    const nextPct = newWeights[i] ?? 0;
    const targetUsdc = (vault.tvlUsdc * nextPct) / 100;
    const deltaUsdc = targetUsdc - asset.valueUsdc;
    const deltaPct = nextPct - currentPct;
    const deltaTokens =
      asset.priceUsdc > 0 ? deltaUsdc / asset.priceUsdc : 0;
    return {
      asset,
      currentPct,
      nextPct,
      deltaPct,
      deltaUsdc,
      deltaTokens,
      idx: i,
    };
  });

  const sells = swaps.filter((s) => s.deltaUsdc < -0.01);
  const buys = swaps.filter((s) => s.deltaUsdc > 0.01);

  function updateWeight(idx: number, val: number) {
    if (rebalance.data || rebalance.error) rebalance.reset();
    const clamped = Math.max(0, Math.min(100, Math.round(val)));
    setNewWeights((prev) => prev.map((w, i) => (i === idx ? clamped : w)));
  }

  function handleConfirm() {
    if (!canConfirm || !vault) return;
    const newWeightsBps: [number, number, number, number] = [
      newWeights[0] * 100,
      newWeights[1] * 100,
      newWeights[2] * 100,
      newWeights[3] * 100,
    ];
    rebalance.mutate({ vault, newWeightsBps, config });
  }

  const ctaLabel = !connected
    ? "Connect creator wallet to rebalance"
    : !isCreator
      ? `Creator only (${shortenAddress(vault.authority)})`
      : !cooldownReady
        ? `Cooldown active (${formatDurationShort(cooldownRemaining) || `${cooldownRemaining}s`} left)`
        : !weightsValid
          ? "Weights must be > 0% and total 100%"
          : !weightsChanged
            ? "Adjust weights to rebalance"
            : rebalance.isPending
              ? "Confirming rebalance…"
              : `Confirm rebalance (${newWeights.join(" / ")})`;

  return (
    <div className="w-full max-w-[1440px] mx-auto px-6 lg:px-10 pt-3 pb-16">
      {/* Breadcrumb bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-[13px] text-tend-muted">
        <div className="flex items-center gap-3">
          <Link
            href="/portfolio"
            className="inline-flex items-center gap-1.5 font-medium text-tend-muted hover:text-tend-text transition"
          >
            <span aria-hidden="true">‹</span> Back to Portfolio
          </Link>
          <span className="text-tend-border">·</span>
          <Link
            href={`/vault/${vault.address}`}
            className="font-medium text-tend-muted hover:text-tend-text transition"
          >
            View {vault.name}
          </Link>
        </div>
        <span>
          Vault creator only ({shortenAddress(vault.authority)}) ·{" "}
          {cooldownLabel} cooldown
        </span>
      </div>

      {/* Main 2-column layout (mirrors Figma Rebalance Vault 38:307) */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_420px] gap-6 items-start">
        {/* LEFT COLUMN: Current vs New Split + Weight Sliders */}
        <TendCard className="p-6 flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-[28px] font-semibold text-tend-text leading-tight">
                Rebalance {vault.name}
              </h1>
              <p className="mt-1 text-[13px] text-tend-muted">
                Update your 4 target weights. Overweight and underweight swaps
                settle atomically through the Devnet Reserve.
              </p>
            </div>
            <div className="flex flex-col items-end gap-1">
              <Chip tone={cooldownReady ? "dot" : "warning"}>
                {cooldownReady
                  ? "Cooldown ready"
                  : `${formatDurationShort(cooldownRemaining) || `${cooldownRemaining}s`} left`}
              </Chip>
              <span className="font-ui text-[11px] text-tend-axis">
                Last rebalanced {lastRebalancedLabel}
              </span>
            </div>
          </div>

          <hr className="border-tend-border/55" />

          {/* Side-by-side Current vs New Split */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <TendPanel className="p-4 flex flex-col gap-3 rounded-[14px]">
              <div className="flex items-center justify-between text-[13px]">
                <span className="font-semibold text-tend-text">
                  Current split
                </span>
                <span className="text-tend-muted tabular-nums">
                  TVL ${vault.tvlUsdc.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC
                </span>
              </div>
              <AllocationBar weights={currentPcts} size="sm" />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                {vault.assets.map((a, idx) => (
                  <span
                    key={a.mint}
                    className="inline-flex items-center gap-1.5"
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[idx]}`}
                    />
                    <span className="font-medium text-tend-text">
                      {a.symbol}
                    </span>
                    <span className="text-tend-muted tabular-nums">
                      {currentPcts[idx]}%
                    </span>
                  </span>
                ))}
              </div>
            </TendPanel>

            <TendPanel className="p-4 flex flex-col gap-3 rounded-[14px] border-tend-accent">
              <div className="flex items-center justify-between text-[13px]">
                <span className="font-semibold text-tend-accent">
                  New split
                </span>
                <span className="text-tend-muted">
                  {swaps.filter((s) => s.deltaPct !== 0).length} weights
                  adjusted
                </span>
              </div>
              <AllocationBar weights={newWeights} size="sm" />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                {swaps.map((s) => (
                  <span
                    key={s.asset.mint}
                    className="inline-flex items-center gap-1.5"
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[s.idx]}`}
                    />
                    <span className="font-medium text-tend-text">
                      {s.asset.symbol}
                    </span>
                    <span className="text-tend-text tabular-nums">
                      {s.nextPct}%
                    </span>
                  </span>
                ))}
              </div>
            </TendPanel>
          </div>

          {/* Target Weight Sliders with previous-weight tick */}
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="text-[16px] font-semibold text-tend-text">
                  Set new target weights
                </span>
                <Chip tone={totalWeight === 100 ? "accent" : "warning"}>
                  Total: {totalWeight}% {totalWeight === 100 ? "✓" : ""}
                </Chip>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={rebalance.isPending}
                  onClick={() => setNewWeights([25, 25, 25, 25])}
                  className="rounded-full bg-tend-chip border border-tend-border px-2.5 py-1 text-[12px] font-medium text-tend-muted hover:text-tend-text cursor-pointer disabled:opacity-50"
                >
                  Equal 25%
                </button>
                <button
                  type="button"
                  disabled={rebalance.isPending}
                  onClick={() => setNewWeights([...currentPcts])}
                  className="rounded-full bg-tend-chip border border-tend-border px-2.5 py-1 text-[12px] font-medium text-tend-muted hover:text-tend-text cursor-pointer disabled:opacity-50"
                >
                  Reset to {currentPcts.join("/")}
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              {swaps.map((s) => (
                <TendPanel
                  key={s.asset.mint}
                  className="flex items-center gap-4 px-4 py-3"
                >
                  <div className="flex w-[188px] shrink-0 items-center gap-2.5 min-w-0">
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${TEND_ASSET_COLORS[s.idx]}`}
                    />
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-[14px] font-semibold text-tend-text leading-tight">
                        <span className="truncate">{s.asset.symbol}</span>
                        {s.deltaPct !== 0 && (
                          <span
                            className={`text-[12px] font-medium tabular-nums shrink-0 ${
                              s.deltaPct < 0
                                ? "text-tend-warn"
                                : "text-tend-accent"
                            }`}
                          >
                            {s.deltaPct > 0
                              ? `+${s.deltaPct}%`
                              : `${s.deltaPct}%`}
                          </span>
                        )}
                      </p>
                      <p className="font-ui text-[11px] text-tend-axis truncate">
                        Was {s.currentPct}% · {s.asset.name}
                      </p>
                    </div>
                  </div>

                  {/* Slider with previous-weight ghost tick */}
                  <div className="relative flex flex-1 items-center">
                    <span
                      className="pointer-events-none absolute top-1/2 -translate-y-1/2 h-3.5 w-[2px] rounded-full bg-tend-muted/70"
                      style={{ left: `${s.currentPct}%` }}
                      title={`Current weight: ${s.currentPct}%`}
                    />
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      disabled={rebalance.isPending}
                      value={s.nextPct}
                      onChange={(e) =>
                        updateWeight(s.idx, Number(e.target.value))
                      }
                      className="w-full h-1.5 cursor-pointer rounded-full disabled:opacity-50"
                      style={{ accentColor: TEND_ASSET_HEX[s.idx] }}
                    />
                  </div>

                  <div className="flex w-[82px] shrink-0 items-center justify-between rounded-[8px] bg-tend-bg border border-tend-border px-2.5 py-1.5">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      disabled={rebalance.isPending}
                      value={s.nextPct}
                      onChange={(e) =>
                        updateWeight(s.idx, Number(e.target.value))
                      }
                      className="w-10 bg-transparent text-[15px] font-semibold text-tend-text outline-none tabular-nums disabled:opacity-60"
                    />
                    <span className="text-[12px] text-tend-muted">%</span>
                  </div>
                </TendPanel>
              ))}
            </div>
          </div>
        </TendCard>

        {/* RIGHT COLUMN: Planned Atomic Swaps + Holder Alert & Confirm */}
        <div className="flex flex-col gap-4">
          <TendCard className="p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold text-tend-text">
                Planned atomic swaps
              </h2>
              <Chip tone="default">1 transaction</Chip>
            </div>

            {vault.tvlUsdc <= 0 ? (
              <TendPanel className="p-4 text-[13px] text-tend-muted leading-relaxed">
                This vault currently has $0 TVL — confirming will update the
                on-chain target weights immediately with no token swaps needed.
              </TendPanel>
            ) : (
              <TendPanel className="p-4 flex flex-col gap-2.5">
                <p className="font-ui text-[11px] uppercase tracking-wider text-tend-axis">
                  Overweight · Vault → Reserve (Sell)
                </p>
                {sells.length === 0 ? (
                  <p className="text-[13px] text-tend-muted">No sells needed</p>
                ) : (
                  sells.map((s) => (
                    <div
                      key={s.asset.mint}
                      className="flex items-center justify-between text-[13px] gap-2"
                    >
                      <span className="inline-flex items-center gap-2 text-tend-text font-medium">
                        <span
                          className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[s.idx]}`}
                        />
                        {s.asset.symbol}{" "}
                        <span className="text-tend-muted font-normal tabular-nums">
                          {s.currentPct}% → {s.nextPct}%
                        </span>
                      </span>
                      <span className="font-medium text-tend-warn tabular-nums text-right">
                        -${Math.abs(s.deltaUsdc).toFixed(2)} (
                        {s.deltaTokens.toFixed(3)} {s.asset.symbol})
                      </span>
                    </div>
                  ))
                )}

                <hr className="border-tend-border/55 my-1" />

                <p className="font-ui text-[11px] uppercase tracking-wider text-tend-axis">
                  Underweight · Reserve → Vault (Buy)
                </p>
                {buys.length === 0 ? (
                  <p className="text-[13px] text-tend-muted">No buys needed</p>
                ) : (
                  buys.map((b) => (
                    <div
                      key={b.asset.mint}
                      className="flex items-center justify-between text-[13px] gap-2"
                    >
                      <span className="inline-flex items-center gap-2 text-tend-text font-medium">
                        <span
                          className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[b.idx]}`}
                        />
                        {b.asset.symbol}{" "}
                        <span className="text-tend-muted font-normal tabular-nums">
                          {b.currentPct}% → {b.nextPct}%
                        </span>
                      </span>
                      <span className="font-medium text-tend-accent tabular-nums text-right">
                        +${b.deltaUsdc.toFixed(2)} (+
                        {b.deltaTokens.toFixed(3)} {b.asset.symbol})
                      </span>
                    </div>
                  ))
                )}
              </TendPanel>
            )}

            <div className="flex flex-col gap-2.5">
              <KeyValueRow
                label="Value preservation guard"
                value="≤ 1% max rounding loss enforced on-chain"
              />
              <KeyValueRow
                label="Next rebalance lock"
                value={`${cooldownLabel} after confirmation`}
                tone="muted"
              />
            </div>
          </TendCard>

          <TendCard className="p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold text-tend-text">
                Holder alert &amp; confirm
              </h2>
              <Chip tone={isCreator ? "accent" : "warning"}>
                {isCreator ? "Creator verified" : "Creator only"}
              </Chip>
            </div>

            <TendPanel className="p-3.5 flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[12px]">
                <span className="inline-flex items-center gap-1.5 font-medium text-tend-accent">
                  <span className="h-1.5 w-1.5 rounded-full bg-tend-accent" />
                  Holder alert banner
                </span>
                <span className="font-ui text-[11px] text-tend-axis">
                  Published to Vault Detail
                </span>
              </div>
              <p className="text-[13px] text-tend-text">
                &ldquo;{vault.name} weights updated to{" "}
                {newWeights.map((w) => `${w}%`).join(" / ")} by creator.&rdquo;
              </p>
            </TendPanel>

            <div className="flex flex-col items-center gap-2.5">
              <PillButton
                variant="primary"
                size="md"
                fullWidth
                className="h-[46px]"
                disabled={!canConfirm}
                onClick={handleConfirm}
              >
                {ctaLabel}
              </PillButton>
              <TxBanner
                isPending={rebalance.isPending}
                signature={rebalance.data?.signature}
                error={rebalance.error}
                pendingLabel="Approve rebalance in wallet & confirming on Devnet…"
                successLabel={`Rebalanced ${vault.name} to ${newWeights.join(" / ")}`}
                onDismiss={() => rebalance.reset()}
              />
              <p className="text-[12px] text-tend-muted">
                Starts a new {cooldownLabel} cooldown · Creator signs once
              </p>
            </div>
          </TendCard>
        </div>
      </div>
    </div>
  );
}

export default function RebalanceVaultPage() {
  return (
    <Suspense fallback={<RebalanceVaultSkeleton />}>
      <RebalanceVaultContent />
    </Suspense>
  );
}
