"use client";

import { useState } from "react";
import Link from "next/link";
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

const VAULT_ASSETS = [
  { ticker: "tSOL", name: "Solana", weightPct: 40, usdValue: 19280 },
  { ticker: "tJUP", name: "Jupiter", weightPct: 30, usdValue: 14460 },
  { ticker: "tWIF", name: "dogwifhat", weightPct: 20, usdValue: 9640 },
  { ticker: "tPYTH", name: "Pyth Network", weightPct: 10, usdValue: 4820 },
] as const;

const CHART_POINTS = [
  1.0, 0.996, 1.006, 1.02, 1.026, 1.021, 1.019, 1.031, 1.044, 1.046, 1.039,
  1.037, 1.045, 1.056, 1.052, 1.046, 1.042, 1.049, 1.06, 1.057, 1.051, 1.055,
  1.069, 1.077, 1.076, 1.071, 1.077, 1.088, 1.094, 1.087, 1.08, 1.084, 1.093,
  1.095, 1.087, 1.081, 1.089, 1.102, 1.106, 1.101, 1.101, 1.112, 1.124,
] as const;

const X_LABELS = ["Launch", "1 Nov", "8 Nov", "15 Nov", "22 Nov", "Today"] as const;
const RANGES = ["1W", "1M", "All"] as const;
const QUICK_AMOUNTS = [50, 100, 500, 1000] as const;

export default function VaultDetailPage() {
  const [range, setRange] = useState<(typeof RANGES)[number]>("All");
  const [mode, setMode] = useState<"invest" | "redeem">("invest");
  const [amountInput, setAmountInput] = useState("100");

  const sharePrice = 1.124;
  const amount = Math.max(0, Number.parseFloat(amountInput) || 0);
  const depositFee = amount * 0.005;
  const netDeposit = amount - depositFee;
  const estShares = netDeposit / sharePrice;
  const minShares = estShares * 0.995;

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
        <span>Vault #1 · Token-2022 Non-Transferable</span>
      </div>

      {/* Main 2-column grid (mirrors Figma Vault Detail 22:621) */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_440px] gap-5 items-start">
        {/* LEFT COLUMN: Vault overview */}
        <TendCard className="p-6 flex flex-col gap-5">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-[28px] font-semibold text-tend-text leading-tight">
                Solana Core
              </h1>
              <p className="mt-1 text-[13px] text-tend-muted">
                Created by{" "}
                <span className="font-medium text-tend-creator">
                  J4Sz...icUv
                </span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Chip tone="active">Creator 4</Chip>
              <Chip tone="dot">Rebalanced 2d ago</Chip>
            </div>
          </div>

          {/* Inset performance chart panel */}
          <TendPanel className="p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-[13px] text-tend-muted">Share price</p>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="font-ui text-[48px] font-bold tracking-[-0.02em] leading-none text-tend-text tabular-nums">
                    {sharePrice.toFixed(3)}
                  </span>
                  <span className="text-[20px] font-semibold tracking-[0.04em] text-tend-muted">
                    USDC
                  </span>
                </div>
                <p className="mt-2 text-[13px] tabular-nums">
                  <span className="font-medium text-tend-accent">
                    ↗ +0.124 (+12.4%)
                  </span>{" "}
                  <span className="text-tend-muted">since launch</span>
                </p>
              </div>

              {/* Legend + Mock badge + Range pills */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 pr-1 text-[12px] font-medium text-tend-muted">
                  <span className="h-2.5 w-2.5 rounded-full bg-tend-panel border-2 border-tend-accent" />
                  Creator rebalance
                </span>
                <Chip tone="warning">Mock data</Chip>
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
              points={CHART_POINTS}
              xLabels={X_LABELS}
              rebalanceIndices={[13, 29]}
              height={264}
            />
          </TendPanel>

          <hr className="border-tend-border/55" />

          {/* 4-Stat strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <p className="text-[13px] text-tend-muted">Total invested</p>
              <p className="mt-1.5 text-[20px] font-semibold text-tend-text tabular-nums">
                $48,200{" "}
                <span className="text-[13px] font-normal text-tend-muted">
                  USDC
                </span>
              </p>
            </div>
            <div>
              <p className="text-[13px] text-tend-muted">Shares issued</p>
              <p className="mt-1.5 text-[20px] font-semibold text-tend-text tabular-nums">
                42,883
              </p>
            </div>
            <div>
              <p className="text-[13px] text-tend-muted">Last rebalanced</p>
              <p className="mt-1.5 text-[20px] font-semibold text-tend-text">
                2 days ago
              </p>
            </div>
            <div>
              <p className="text-[13px] text-tend-muted">Rebalance status</p>
              <p className="mt-1.5 text-[20px] font-semibold text-tend-accent">
                Ready{" "}
                <span className="text-[13px] font-normal text-tend-muted">
                  · 24h cooldown
                </span>
              </p>
            </div>
          </div>

          <hr className="border-tend-border/55" />

          {/* What's inside: 20-pill bar + 4 asset tiles */}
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
              weights={VAULT_ASSETS.map((a) => a.weightPct)}
              size="md"
            />

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {VAULT_ASSETS.map((asset, idx) => (
                <TendPanel
                  key={asset.ticker}
                  className="px-3.5 py-3 flex items-center justify-between gap-2 rounded-[10px]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${TEND_ASSET_COLORS[idx]}`}
                    />
                    <div className="min-w-0">
                      <p className="text-[16px] font-semibold text-tend-text leading-tight">
                        {asset.ticker}
                      </p>
                      <p className="text-[13px] text-tend-muted truncate">
                        {asset.name}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[16px] font-semibold text-tend-text tabular-nums leading-tight">
                      {asset.weightPct}%
                    </p>
                    <p className="text-[13px] text-tend-muted tabular-nums">
                      ${asset.usdValue.toLocaleString()}
                    </p>
                  </div>
                </TendPanel>
              ))}
            </div>
          </div>
        </TendCard>

        {/* RIGHT COLUMN: Action Ticket + Vault Terms & Fees */}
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
                    <span className="tabular-nums">Balance: —</span>
                  </div>
                  <TendPanel className="flex items-center justify-between px-4 py-3">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      className="w-full bg-transparent text-[28px] font-semibold text-tend-text outline-none tabular-nums"
                      placeholder="0"
                    />
                    <span className="rounded-full bg-tend-chip border border-tend-border px-3 py-1.5 font-ui text-[13px] font-semibold text-tend-text">
                      USDC
                    </span>
                  </TendPanel>
                  <div className="grid grid-cols-5 gap-1.5">
                    {QUICK_AMOUNTS.map((amt) => {
                      const active = amount === amt;
                      return (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setAmountInput(String(amt))}
                          className={`rounded-full py-1.5 text-[12px] font-medium border transition cursor-pointer ${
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
                      onClick={() => setAmountInput("1250")}
                      className="rounded-full py-1.5 text-[12px] font-medium bg-tend-chip border border-tend-border text-tend-muted hover:text-tend-text transition cursor-pointer"
                    >
                      Max
                    </button>
                  </div>
                </div>

                {/* 2x2 Net split breakdown */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-[13px] text-tend-muted">
                    <span className="tabular-nums">
                      Net {netDeposit.toFixed(2)} USDC splits into
                    </span>
                    <span>4 assets</span>
                  </div>
                  <TendPanel className="grid grid-cols-2 divide-x divide-y divide-tend-border/60 overflow-hidden">
                    {VAULT_ASSETS.map((asset, idx) => (
                      <div
                        key={asset.ticker}
                        className="flex items-center justify-between px-3.5 py-2.5 text-[13px]"
                      >
                        <span className="inline-flex items-center gap-1.5 font-medium text-tend-text">
                          <span
                            className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[idx]}`}
                          />
                          {asset.ticker}
                        </span>
                        <span className="text-tend-muted tabular-nums">
                          {((netDeposit * asset.weightPct) / 100).toFixed(2)} USDC
                        </span>
                      </div>
                    ))}
                  </TendPanel>
                </div>

                <div className="flex flex-col gap-2">
                  <KeyValueRow
                    label="Deposit fee (0.50%)"
                    value={`${depositFee.toFixed(2)} USDC`}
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
                        ≈ {estShares.toFixed(2)} shares
                      </span>
                    }
                    tone="accent"
                  />
                  <KeyValueRow
                    label="Minimum (0.5% slippage)"
                    value={`${minShares.toFixed(2)} shares`}
                    tone="muted"
                  />
                </div>

                <div className="flex flex-col items-center gap-2.5">
                  <PillButton variant="primary" size="md" fullWidth className="h-[46px]">
                    Connect wallet to invest
                  </PillButton>
                  <p className="text-[13px] text-tend-muted text-center">
                    Redeem any time for USDC or the four tokens
                  </p>
                </div>
              </>
            ) : (
              <div className="flex flex-col gap-4 py-2">
                <p className="text-[13px] text-tend-muted leading-relaxed">
                  Burn your non-transferable vault shares to exit either in{" "}
                  <span className="text-tend-text font-medium">USDC</span> or
                  the{" "}
                  <span className="text-tend-text font-medium">
                    4 underlying tokens
                  </span>
                  . Performance fees only apply on profit above your personal
                  HWM.
                </p>
                <Link href="/portfolio" className="w-full">
                  <PillButton variant="primary" size="md" fullWidth className="h-[46px]">
                    Open Redeem in Portfolio
                  </PillButton>
                </Link>
              </div>
            )}
          </TendCard>

          {/* Card 2: Vault terms & fees */}
          <TendCard className="p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-semibold text-tend-text">
                Vault terms &amp; fees
              </h2>
              <Chip tone="accent">Thursday Payday</Chip>
            </div>
            <hr className="border-tend-border/55" />
            <div className="flex flex-col gap-3">
              <KeyValueRow label="Deposit fee" value="0.50% to Tend treasury" />
              <KeyValueRow
                label="Performance fee"
                value="10% on profit above HWM"
              />
              <KeyValueRow
                label="Profit fee split"
                value="80% creator · 20% Tend"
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
