"use client";

import { useState } from "react";
import Link from "next/link";
import { TendCard, TendPanel } from "@/components/ui/TendCard";
import { PillButton } from "@/components/ui/PillButton";
import { Chip } from "@/components/ui/Chip";
import {
  AllocationBar,
  TEND_ASSET_COLORS,
  TEND_ASSET_HEX,
} from "@/components/ui/AllocationBar";
import { KeyValueRow } from "@/components/ui/KeyValueRow";

const CURRENT_ASSETS = [
  { ticker: "tSOL", name: "Solana", currentPct: 40, price: 150 },
  { ticker: "tJUP", name: "Jupiter", currentPct: 30, price: 1 },
  { ticker: "tWIF", name: "dogwifhat", currentPct: 20, price: 2.5 },
  { ticker: "tPYTH", name: "Pyth Network", currentPct: 10, price: 0.4 },
] as const;

const TVL_USDC = 18400;

export default function RebalanceVaultPage() {
  const [newWeights, setNewWeights] = useState<number[]>([25, 35, 25, 15]);
  const totalWeight = newWeights.reduce((a, b) => a + b, 0);
  const isValid = totalWeight === 100 && newWeights.every((w) => w > 0);

  const swaps = CURRENT_ASSETS.map((asset, i) => {
    const nextPct = newWeights[i] ?? 0;
    const deltaPct = nextPct - asset.currentPct;
    const deltaUsdc = (TVL_USDC * deltaPct) / 100;
    const deltaTokens = deltaUsdc / asset.price;
    return { ...asset, nextPct, deltaPct, deltaUsdc, deltaTokens, idx: i };
  });

  const sells = swaps.filter((s) => s.deltaPct < 0);
  const buys = swaps.filter((s) => s.deltaPct > 0);

  function updateWeight(idx: number, val: number) {
    const clamped = Math.max(0, Math.min(100, Math.round(val)));
    setNewWeights((prev) => prev.map((w, i) => (i === idx ? clamped : w)));
  }

  return (
    <div className="mx-auto max-w-[1622px] px-6 pt-3 pb-16">
      {/* Breadcrumb bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-[13px] text-tend-muted">
        <Link
          href="/portfolio"
          className="inline-flex items-center gap-1.5 font-medium text-tend-muted hover:text-tend-text transition"
        >
          <span aria-hidden="true">‹</span> Back to Portfolio
        </Link>
        <span>
          Vault creator only · 24h cooldown between rebalances
        </span>
      </div>

      {/* Main 2-column layout (mirrors Figma Rebalance Vault 38:307) */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_520px] gap-5 items-start">
        {/* LEFT COLUMN: Current vs New Split + Weight Sliders */}
        <TendCard className="p-6 flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-[28px] font-semibold text-tend-text leading-tight">
                Rebalance Solana DeFi Core
              </h1>
              <p className="mt-1 text-[13px] text-tend-muted">
                Update your 4 target weights. Overweight and underweight swaps
                settle atomically via the reserve.
              </p>
            </div>
            <div className="flex flex-col items-end gap-1">
              <Chip tone="dot">Cooldown ready · 0h 00m left</Chip>
              <span className="font-ui text-[11px] text-tend-axis">
                Last rebalanced 2 days ago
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
                  TVL ${TVL_USDC.toLocaleString()} USDC
                </span>
              </div>
              <AllocationBar
                weights={CURRENT_ASSETS.map((a) => a.currentPct)}
                size="sm"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                {CURRENT_ASSETS.map((a, idx) => (
                  <span key={a.ticker} className="inline-flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[idx]}`}
                    />
                    <span className="font-medium text-tend-text">{a.ticker}</span>
                    <span className="text-tend-muted tabular-nums">
                      {a.currentPct}%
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
                  {swaps.filter((s) => s.deltaPct !== 0).length} weights adjusted
                </span>
              </div>
              <AllocationBar weights={newWeights} size="sm" />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                {swaps.map((a) => (
                  <span key={a.ticker} className="inline-flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[a.idx]}`}
                    />
                    <span className="font-medium text-tend-text">{a.ticker}</span>
                    <span className="text-tend-text tabular-nums">
                      {a.nextPct}%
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
                  onClick={() => setNewWeights([25, 25, 25, 25])}
                  className="rounded-full bg-tend-chip border border-tend-border px-2.5 py-1 text-[12px] font-medium text-tend-muted hover:text-tend-text cursor-pointer"
                >
                  Equal 25%
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setNewWeights(CURRENT_ASSETS.map((a) => a.currentPct))
                  }
                  className="rounded-full bg-tend-chip border border-tend-border px-2.5 py-1 text-[12px] font-medium text-tend-muted hover:text-tend-text cursor-pointer"
                >
                  Reset to 40/30/20/10
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              {swaps.map((a) => (
                <TendPanel
                  key={a.ticker}
                  className="flex items-center gap-4 px-4 py-3"
                >
                  <div className="flex w-[178px] shrink-0 items-center gap-2.5">
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${TEND_ASSET_COLORS[a.idx]}`}
                    />
                    <div>
                      <p className="flex items-center gap-1.5 text-[15px] font-semibold text-tend-text leading-tight">
                        <span>{a.ticker}</span>
                        {a.deltaPct !== 0 && (
                          <span
                            className={`text-[12px] font-medium tabular-nums ${
                              a.deltaPct < 0
                                ? "text-tend-warn"
                                : "text-tend-accent"
                            }`}
                          >
                            {a.deltaPct > 0 ? `+${a.deltaPct}%` : `${a.deltaPct}%`}
                          </span>
                        )}
                      </p>
                      <p className="font-ui text-[11px] text-tend-axis">
                        Was {a.currentPct}% · {a.name}
                      </p>
                    </div>
                  </div>

                  {/* Slider with previous-weight ghost tick */}
                  <div className="relative flex flex-1 items-center">
                    <span
                      className="pointer-events-none absolute top-1/2 -translate-y-1/2 h-3.5 w-[2px] rounded-full bg-tend-muted/70"
                      style={{ left: `${a.currentPct}%` }}
                      title={`Previous weight: ${a.currentPct}%`}
                    />
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={a.nextPct}
                      onChange={(e) =>
                        updateWeight(a.idx, Number(e.target.value))
                      }
                      className="w-full h-1.5 cursor-pointer rounded-full"
                      style={{ accentColor: TEND_ASSET_HEX[a.idx] }}
                    />
                  </div>

                  <div className="flex w-[82px] shrink-0 items-center justify-between rounded-[8px] bg-tend-bg border border-tend-border px-2.5 py-1.5">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={a.nextPct}
                      onChange={(e) =>
                        updateWeight(a.idx, Number(e.target.value))
                      }
                      className="w-10 bg-transparent text-[15px] font-semibold text-tend-text outline-none tabular-nums"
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

            <TendPanel className="p-4 flex flex-col gap-2.5">
              <p className="font-ui text-[11px] uppercase tracking-wider text-tend-axis">
                Overweight · Vault → Reserve (Sell)
              </p>
              {sells.length === 0 ? (
                <p className="text-[13px] text-tend-muted">No sells needed</p>
              ) : (
                sells.map((s) => (
                  <div
                    key={s.ticker}
                    className="flex items-center justify-between text-[13px]"
                  >
                    <span className="inline-flex items-center gap-2 text-tend-text font-medium">
                      <span
                        className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[s.idx]}`}
                      />
                      {s.ticker}{" "}
                      <span className="text-tend-muted font-normal tabular-nums">
                        {s.currentPct}% → {s.nextPct}%
                      </span>
                    </span>
                    <span className="font-medium text-tend-warn tabular-nums">
                      -${Math.abs(s.deltaUsdc).toLocaleString()} (
                      {s.deltaTokens.toFixed(2)} {s.ticker})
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
                    key={b.ticker}
                    className="flex items-center justify-between text-[13px]"
                  >
                    <span className="inline-flex items-center gap-2 text-tend-text font-medium">
                      <span
                        className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[b.idx]}`}
                      />
                      {b.ticker}{" "}
                      <span className="text-tend-muted font-normal tabular-nums">
                        {b.currentPct}% → {b.nextPct}%
                      </span>
                    </span>
                    <span className="font-medium text-tend-accent tabular-nums">
                      +${b.deltaUsdc.toLocaleString()} (+
                      {b.deltaTokens.toFixed(2)} {b.ticker})
                    </span>
                  </div>
                ))
              )}
            </TendPanel>

            <div className="flex flex-col gap-2.5">
              <KeyValueRow
                label="Reserve liquidity check"
                value="Sufficient across all 4 assets ✓"
                tone="accent"
              />
              <KeyValueRow
                label="Target tolerance & value check"
                value="Within 1% · ≤1% max value loss"
              />
              <KeyValueRow
                label="Next rebalance lock"
                value="24 hours after confirmation"
                tone="muted"
              />
            </div>
          </TendCard>

          <TendCard className="p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold text-tend-text">
                Holder alert &amp; confirm
              </h2>
              <Chip tone="default">14 vault holders</Chip>
            </div>

            <TendPanel className="p-3.5 flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[12px]">
                <span className="inline-flex items-center gap-1.5 font-medium text-tend-accent">
                  <span className="h-1.5 w-1.5 rounded-full bg-tend-accent" />
                  Holder alert banner
                </span>
                <span className="font-ui text-[11px] text-tend-axis">
                  Shown on Vault Detail &amp; Portfolio
                </span>
              </div>
              <p className="text-[13px] text-tend-text">
                &ldquo;Solana DeFi Core weights updated to{" "}
                {newWeights.join("/")} by creator.&rdquo;
              </p>
            </TendPanel>

            <div className="flex flex-col items-center gap-2">
              <PillButton
                variant="primary"
                size="md"
                fullWidth
                className="h-[46px]"
                disabled={!isValid}
              >
                Confirm rebalance ({newWeights.join(" / ")})
              </PillButton>
              <p className="text-[12px] text-tend-muted">
                Starts a new 24-hour cooldown · Creator signs once
              </p>
            </div>
          </TendCard>
        </div>
      </div>
    </div>
  );
}
