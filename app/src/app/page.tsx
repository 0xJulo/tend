"use client";

import { useState } from "react";
import Link from "next/link";
import { TendCard, TendPanel } from "@/components/ui/TendCard";
import { PillButton } from "@/components/ui/PillButton";
import {
  AllocationBar,
  TEND_ASSET_COLORS,
} from "@/components/ui/AllocationBar";
import { SparklineChart } from "@/components/ui/SparklineChart";
import { ModalHeader } from "@/components/ui/ModalHeader";
import { KeyValueRow } from "@/components/ui/KeyValueRow";

interface PreviewVault {
  address: string;
  name: string;
  creator: string;
  sharePrice: number;
  returnPct: number;
  tvlUsdc: number;
  assets: readonly { ticker: string; weightPct: number }[];
  chart: readonly number[];
}

// UI preview data aligned with your seeded Devnet vaults + Figma Discover screen.
// Next step wires these cards to live Devnet RPC via Codama!
const PREVIEW_VAULTS: readonly PreviewVault[] = [
  {
    address: "Ds3mQBPGGxQzAdysAUbo33QQbEtr9Emd4HbdVd1oQBAP",
    name: "Solana Core",
    creator: "J4Sz...icUv",
    sharePrice: 1.124,
    returnPct: 12.4,
    tvlUsdc: 48200,
    assets: [
      { ticker: "tSOL", weightPct: 40 },
      { ticker: "tJUP", weightPct: 30 },
      { ticker: "tWIF", weightPct: 20 },
      { ticker: "tPYTH", weightPct: 10 },
    ],
    chart: [1.0, 1.01, 1.005, 1.028, 1.022, 1.046, 1.038, 1.062, 1.055, 1.078, 1.072, 1.094, 1.089, 1.114, 1.124],
  },
  {
    address: "5WCJvs7A9PtUa45ez8koopFnQUYZsdXz3K2YM5p9Ppn4",
    name: "Equal Split",
    creator: "J4Sz...icUv",
    sharePrice: 1.087,
    returnPct: 8.7,
    tvlUsdc: 18400,
    assets: [
      { ticker: "tSOL", weightPct: 25 },
      { ticker: "tJUP", weightPct: 25 },
      { ticker: "tWIF", weightPct: 25 },
      { ticker: "tPYTH", weightPct: 25 },
    ],
    chart: [1.0, 0.998, 1.012, 1.024, 1.02, 1.036, 1.031, 1.048, 1.059, 1.054, 1.066, 1.074, 1.07, 1.081, 1.087],
  },
  {
    address: "vault-preview-3",
    name: "Steady Majors",
    creator: "7xKp...3fQz",
    sharePrice: 1.142,
    returnPct: 14.2,
    tvlUsdc: 31950,
    assets: [
      { ticker: "SOL", weightPct: 40 },
      { ticker: "JUP", weightPct: 30 },
      { ticker: "JTO", weightPct: 20 },
      { ticker: "BONK", weightPct: 10 },
    ],
    chart: [1.0, 1.015, 1.022, 1.018, 1.04, 1.055, 1.051, 1.074, 1.088, 1.082, 1.105, 1.118, 1.112, 1.132, 1.142],
  },
  {
    address: "vault-preview-4",
    name: "Yield Hunters",
    creator: "Hm2T...kV8e",
    sharePrice: 1.064,
    returnPct: 6.4,
    tvlUsdc: 12600,
    assets: [
      { ticker: "JUP", weightPct: 30 },
      { ticker: "RAY", weightPct: 25 },
      { ticker: "ORCA", weightPct: 25 },
      { ticker: "DRIFT", weightPct: 20 },
    ],
    chart: [1.0, 1.004, 1.01, 1.008, 1.018, 1.022, 1.019, 1.031, 1.038, 1.035, 1.045, 1.052, 1.049, 1.058, 1.064],
  },
];

const X_LABELS = ["27 Oct", "2 Nov", "8 Nov", "14 Nov", "20 Nov", "26 Nov"] as const;
const RANGES = ["1W", "1M", "All"] as const;
const QUICK_AMOUNTS = [50, 100, 500, 1000] as const;

export default function DiscoverPage() {
  const [selectedRange, setSelectedRange] = useState<(typeof RANGES)[number]>("All");
  const [investVault, setInvestVault] = useState<PreviewVault | null>(null);
  const [amountInput, setAmountInput] = useState("100");

  const parsedAmount = Math.max(0, Number.parseFloat(amountInput) || 0);
  const depositFeeUsdc = parsedAmount * 0.005;
  const netDepositUsdc = parsedAmount - depositFeeUsdc;
  const estShares = investVault ? netDepositUsdc / investVault.sharePrice : 0;
  const minShares = estShares * 0.995;

  return (
    <div className="mx-auto max-w-[1622px] px-6 pt-5 pb-16">
      {/* Subtle filter & status header */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center rounded-full bg-tend-chip-active border border-tend-border px-3.5 py-1.5 text-[13px] font-medium text-tend-text">
            All vaults
          </span>
          <span className="inline-flex items-center rounded-full bg-tend-chip border border-tend-border px-3.5 py-1.5 text-[13px] text-tend-muted">
            Top return
          </span>
          <span className="inline-flex items-center rounded-full bg-tend-chip border border-tend-border px-3.5 py-1.5 text-[13px] text-tend-muted">
            Highest TVL
          </span>
        </div>
        <p className="text-[13px] text-tend-muted">
          UI preview · Live Devnet data hookup next
        </p>
      </div>

      {/* 2-Column Creator 4 Vault Grid (matches Figma Discover 1:2) */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {PREVIEW_VAULTS.map((vault) => (
          <TendCard
            key={vault.address}
            className="p-[18px] flex flex-col gap-5"
          >
            {/* Upper row: Left identity + return + CTAs | Right inset chart panel */}
            <div className="flex flex-col sm:flex-row gap-5">
              {/* Left column (~200px) */}
              <div className="flex sm:w-[205px] shrink-0 flex-col justify-between gap-5">
                <div>
                  <h2 className="text-[28px] font-semibold text-tend-text leading-tight">
                    {vault.name}
                  </h2>
                  <p className="mt-1 text-[13px] text-tend-muted">
                    Created by{" "}
                    <span className="font-medium text-tend-creator">
                      {vault.creator}
                    </span>
                  </p>
                </div>

                <div>
                  <p className="font-ui text-[44px] font-bold tracking-[-0.02em] leading-none text-tend-accent tabular-nums">
                    +{vault.returnPct.toFixed(1)}%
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
                      setInvestVault(vault);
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
                        ${(vault.tvlUsdc / 1000).toFixed(1)}K
                      </p>
                      <p className="text-[13px] text-tend-muted mt-0.5">TVL</p>
                    </div>
                  </div>

                  {/* Range chips */}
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
                  points={vault.chart}
                  xLabels={X_LABELS}
                  height={178}
                />
              </TendPanel>
            </div>

            {/* Bottom: Monotonic 20-pill allocation bar + 4-asset legend */}
            <div className="flex flex-col gap-3 px-1">
              <AllocationBar
                weights={vault.assets.map((a) => a.weightPct)}
                size="md"
              />
              <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
                {vault.assets.map((asset, idx) => (
                  <div key={asset.ticker} className="inline-flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[idx]}`}
                    />
                    <span className="font-semibold text-tend-text">
                      {asset.ticker}
                    </span>
                    <span className="text-tend-muted tabular-nums">
                      {asset.weightPct}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </TendCard>
        ))}
      </div>

      {/* Quick-Invest Modal Overlay (synced with Discover Invest + 0.50% deposit fee) */}
      {investVault && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-tend-ink/80 backdrop-blur-sm p-4"
          onClick={() => setInvestVault(null)}
        >
          <TendCard
            className="w-full max-w-[560px] p-6 border-tend-border flex flex-col gap-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <ModalHeader
              title={`Invest in ${investVault.name}`}
              subtitle="Deposit USDC. Net funds split across the 4 assets at target weights."
              onClose={() => setInvestVault(null)}
            />

            {/* Amount input */}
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
              <div className="flex items-center gap-2">
                {QUICK_AMOUNTS.map((amt) => {
                  const active = parsedAmount === amt;
                  return (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setAmountInput(String(amt))}
                      className={`flex-1 rounded-full py-1.5 text-[12px] font-medium border transition cursor-pointer ${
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

            {/* 2x2 Net deposit split preview */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-[13px] text-tend-muted">
                <span>
                  Net {netDepositUsdc.toFixed(2)} USDC splits into
                </span>
                <span>0.50% deposit fee</span>
              </div>
              <TendPanel className="grid grid-cols-2 divide-x divide-y divide-tend-border/60 overflow-hidden">
                {investVault.assets.map((asset, idx) => {
                  const slice = (netDepositUsdc * asset.weightPct) / 100;
                  return (
                    <div
                      key={asset.ticker}
                      className="flex items-center justify-between px-3.5 py-2.5 text-[13px]"
                    >
                      <span className="inline-flex items-center gap-2 font-medium text-tend-text">
                        <span
                          className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[idx]}`}
                        />
                        {asset.ticker}
                      </span>
                      <span className="text-tend-muted tabular-nums">
                        {slice.toFixed(2)} USDC ({asset.weightPct}%)
                      </span>
                    </div>
                  );
                })}
              </TendPanel>
            </div>

            {/* Summary */}
            <div className="flex flex-col gap-2">
              <KeyValueRow
                label="Deposit fee (0.50%)"
                value={`${depositFeeUsdc.toFixed(2)} USDC`}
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

            <div className="flex flex-col items-center gap-2">
              <PillButton variant="primary" size="md" fullWidth>
                Deposit {parsedAmount > 0 ? `${parsedAmount} USDC` : "USDC"}
              </PillButton>
              <p className="text-[12px] text-tend-muted">
                Redeem any time for USDC or the four tokens · Non-transferable shares
              </p>
            </div>
          </TendCard>
        </div>
      )}
    </div>
  );
}
