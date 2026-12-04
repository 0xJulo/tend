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
import { KeyValueRow } from "@/components/ui/KeyValueRow";
import { ModalHeader } from "@/components/ui/ModalHeader";
import { SegmentedTabs } from "@/components/ui/SegmentedTabs";

interface PositionPreview {
  address: string;
  name: string;
  creator: string;
  aboveHwm: boolean;
  shares: number;
  sharePrice: number;
  hwm: number;
  assets: readonly { ticker: string; weightPct: number }[];
}

const POSITIONS: readonly PositionPreview[] = [
  {
    address: "Ds3mQBPGGxQzAdysAUbo33QQbEtr9Emd4HbdVd1oQBAP",
    name: "Solana Core",
    creator: "9vR2...4mQx",
    aboveHwm: true,
    shares: 2000,
    sharePrice: 1.124,
    hwm: 1.0,
    assets: [
      { ticker: "tSOL", weightPct: 40 },
      { ticker: "tJUP", weightPct: 30 },
      { ticker: "tWIF", weightPct: 20 },
      { ticker: "tPYTH", weightPct: 10 },
    ],
  },
  {
    address: "5WCJvs7A9PtUa45ez8koopFnQUYZsdXz3K2YM5p9Ppn4",
    name: "Equal Split",
    creator: "Hm2T...kV8e",
    aboveHwm: false,
    shares: 1200,
    sharePrice: 0.971,
    hwm: 0.991,
    assets: [
      { ticker: "tSOL", weightPct: 25 },
      { ticker: "tJUP", weightPct: 25 },
      { ticker: "tWIF", weightPct: 25 },
      { ticker: "tPYTH", weightPct: 25 },
    ],
  },
];

export default function PortfolioPage() {
  const [redeemTarget, setRedeemTarget] = useState<PositionPreview | null>(null);
  const [redeemMode, setRedeemMode] = useState<"cash" | "tokens">("cash");
  const [redeemSharesInput, setRedeemSharesInput] = useState("1000");

  const sharesToRedeem = Math.max(
    0,
    Math.min(
      redeemTarget?.shares ?? 0,
      Number.parseFloat(redeemSharesInput) || 0,
    ),
  );
  const grossUsdc = redeemTarget ? sharesToRedeem * redeemTarget.sharePrice : 0;
  const profitUsdc =
    redeemTarget && redeemTarget.sharePrice > redeemTarget.hwm
      ? sharesToRedeem * (redeemTarget.sharePrice - redeemTarget.hwm)
      : 0;
  const perfFeeUsdc = profitUsdc * 0.1;
  const feeShares =
    redeemTarget && redeemTarget.sharePrice > 0
      ? perfFeeUsdc / redeemTarget.sharePrice
      : 0;
  const netShares = Math.max(0, sharesToRedeem - feeShares);
  const netUsdc = redeemTarget ? netShares * redeemTarget.sharePrice : 0;
  const minUsdc = netUsdc * 0.995;

  return (
    <div className="mx-auto max-w-[1622px] px-6 pt-4 pb-16 flex flex-col gap-6">
      {/* Top 4-KPI Summary Strip (mirrors Figma Portfolio 36:307) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <TendCard className="p-5 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-tend-muted">Portfolio value</span>
            <Chip tone="active">2 active</Chip>
          </div>
          <p className="text-[30px] font-semibold text-tend-text tabular-nums leading-tight">
            $3,412.60{" "}
            <span className="text-[13px] font-normal text-tend-muted">
              USDC
            </span>
          </p>
          <p className="text-[12px] text-tend-accent tabular-nums">
            ↗ +$224.00 (+7.0%) across 2 vaults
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
            1d 11h 42m
          </p>
          <p className="text-[12px] text-tend-muted tabular-nums">
            Thu 00:00 UTC · Est. open fee ~$24.80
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
            $186.40{" "}
            <span className="text-[13px] font-normal text-tend-muted">
              USDC
            </span>
          </p>
          <p className="text-[12px] text-tend-accent tabular-nums">
            165.84 shares · 0% perf fee on redeem
          </p>
        </TendCard>

        <TendCard className="p-5 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-tend-muted">Wallet USDC</span>
            <Chip tone="default">Devnet</Chip>
          </div>
          <p className="text-[30px] font-semibold text-tend-text tabular-nums leading-tight">
            $1,250.00{" "}
            <span className="text-[13px] font-normal text-tend-muted">
              USDC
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
              <span className="inline-flex items-center rounded-full bg-tend-accent px-4 py-1.5 font-ui text-[13px] font-semibold text-tend-ink">
                Your investments (2)
              </span>
              <span className="inline-flex items-center rounded-full bg-tend-chip border border-tend-border px-4 py-1.5 font-ui text-[13px] font-medium text-tend-muted">
                Created by you (1)
              </span>
            </div>
            <span className="text-[12px] text-tend-muted">
              Token-2022 Non-Transferable shares · HWM tracked per vault
            </span>
          </div>

          {POSITIONS.map((pos) => {
            const val = pos.shares * pos.sharePrice;
            const pnl = pos.shares * (pos.sharePrice - pos.hwm);
            const pnlPct = ((pos.sharePrice - pos.hwm) / pos.hwm) * 100;
            const openFeeUsdc = pnl > 0 ? pnl * 0.1 : 0;
            const openFeeShares = openFeeUsdc / pos.sharePrice;

            return (
              <TendCard key={pos.address} className="p-5 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-[22px] font-semibold text-tend-text leading-tight">
                        {pos.name}
                      </h2>
                      <Chip tone={pos.aboveHwm ? "dot" : "default"}>
                        {pos.aboveHwm
                          ? "Above HWM · Settles Thu"
                          : "Below HWM · 0% fee"}
                      </Chip>
                    </div>
                    <p className="mt-1 text-[13px] text-tend-muted">
                      Created by{" "}
                      <span className="font-medium text-tend-creator">
                        {pos.creator}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Link href={`/vault/${pos.address}`}>
                      <PillButton variant="secondary" size="sm">
                        View vault
                      </PillButton>
                    </Link>
                    <PillButton
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setRedeemSharesInput(String(Math.round(pos.shares / 2)));
                        setRedeemMode("cash");
                        setRedeemTarget(pos);
                      }}
                    >
                      Redeem
                    </PillButton>
                  </div>
                </div>

                {/* 5-stat inset row */}
                <TendPanel className="grid grid-cols-2 sm:grid-cols-5 gap-3 px-4 py-3.5">
                  <div>
                    <p className="text-[12px] text-tend-muted">Your position</p>
                    <p className="mt-0.5 text-[15px] font-semibold text-tend-text tabular-nums">
                      ${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                    <p className="font-ui text-[11px] text-tend-axis tabular-nums">
                      {pos.shares.toLocaleString()}.00 shares
                    </p>
                  </div>
                  <div>
                    <p className="text-[12px] text-tend-muted">Share price</p>
                    <p className="mt-0.5 text-[15px] font-semibold text-tend-text tabular-nums">
                      {pos.sharePrice.toFixed(3)} USDC
                    </p>
                    <p className="font-ui text-[11px] text-tend-axis">
                      Current NAV
                    </p>
                  </div>
                  <div>
                    <p className="text-[12px] text-tend-muted">Personal HWM</p>
                    <p className="mt-0.5 text-[15px] font-semibold text-tend-text tabular-nums">
                      {pos.hwm.toFixed(3)} USDC
                    </p>
                    <p className="font-ui text-[11px] text-tend-axis">
                      Weighted entry
                    </p>
                  </div>
                  <div>
                    <p className="text-[12px] text-tend-muted">Unrealised P&amp;L</p>
                    <p
                      className={`mt-0.5 text-[15px] font-semibold tabular-nums ${
                        pnl >= 0 ? "text-tend-accent" : "text-tend-muted"
                      }`}
                    >
                      {pnl >= 0 ? "+" : "-"}$
                      {Math.abs(pnl).toFixed(2)} ({pnlPct >= 0 ? "+" : ""}
                      {pnlPct.toFixed(1)}%)
                    </p>
                    <p className="font-ui text-[11px] text-tend-axis">
                      Since entry
                    </p>
                  </div>
                  <div>
                    <p className="text-[12px] text-tend-muted">
                      Open perf fee (10%)
                    </p>
                    <p
                      className={`mt-0.5 text-[15px] font-semibold tabular-nums ${
                        openFeeUsdc > 0 ? "text-tend-warn" : "text-tend-accent"
                      }`}
                    >
                      {openFeeUsdc > 0
                        ? `$${openFeeUsdc.toFixed(2)} (${openFeeShares.toFixed(2)} sh)`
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
                    weights={pos.assets.map((a) => a.weightPct)}
                    size="sm"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    {pos.assets.map((asset, idx) => (
                      <span
                        key={asset.ticker}
                        className="inline-flex items-center gap-1.5"
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[idx]}`}
                        />
                        <span className="font-medium text-tend-text">
                          {asset.ticker}
                        </span>
                        <span className="text-tend-muted tabular-nums">
                          {asset.weightPct}%
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              </TendCard>
            );
          })}

          {/* Vault created by you strip */}
          <TendCard className="px-5 py-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[17px] font-semibold text-tend-text">
                  Solana DeFi Core
                </h3>
                <Chip tone="active">Created by you</Chip>
                <Chip tone="dot">Rebalance ready</Chip>
              </div>
              <p className="mt-1 text-[13px] text-tend-muted tabular-nums">
                TVL $18,400 USDC · 14 investors · Earned 165.84 fee shares
                ($186.40)
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Link href="/rebalance/Ds3mQBPGGxQzAdysAUbo33QQbEtr9Emd4HbdVd1oQBAP">
                <PillButton variant="secondary" size="sm">
                  Rebalance weights
                </PillButton>
              </Link>
              <PillButton
                variant="secondary"
                size="sm"
                className="border-tend-accent text-tend-accent"
              >
                Redeem fees (0%)
              </PillButton>
            </div>
          </TendCard>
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
                value="1d 11h 42m"
                tone="accent"
              />
              <KeyValueRow
                label="Last settled epoch"
                value="Thu 26 Nov · 00:00 UTC"
                tone="muted"
              />
            </TendPanel>

            <div className="flex flex-col gap-2.5">
              <KeyValueRow
                label="Solana Core (above HWM)"
                value="22.06 sh (~$24.80)"
                tone="warning"
              />
              <KeyValueRow
                label="Equal Split (below HWM)"
                value="0 sh ($0.00)"
                tone="accent"
              />
              <KeyValueRow
                label="Fee split (if profitable)"
                value="80% creator · 20% Tend"
                tone="muted"
              />
            </div>

            <p className="text-[12px] text-tend-muted leading-relaxed">
              Settled in shares via Token-2022 Permanent Delegate. Underlying
              vault assets never move, and losses are never charged.
            </p>

            <PillButton variant="ghost" size="sm" fullWidth disabled>
              Already settled for this epoch
            </PillButton>
          </TendCard>

          <TendCard className="p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold text-tend-text">
                Creator earnings
              </h2>
              <Chip tone="accent">0% perf fee</Chip>
            </div>

            <TendPanel className="p-4 flex flex-col gap-2.5">
              <KeyValueRow
                label={
                  <span className="font-semibold text-tend-text">
                    Solana DeFi Core
                  </span>
                }
                value="165.84 shares"
                tone="accent"
              />
              <KeyValueRow
                label="Current redeemable value"
                value="$186.40 USDC"
              />
              <KeyValueRow
                label="Redemption exemption"
                value="Creator wallet (0% fee)"
                tone="muted"
              />
            </TendPanel>

            <PillButton variant="secondary" size="md" fullWidth>
              Redeem creator shares for USDC or tokens
            </PillButton>
          </TendCard>
        </div>
      </div>

      {/* Redeem Modal (mirrors Figma Portfolio — Redeem 36:592 + Cash / 4 Tokens tabs!) */}
      {redeemTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-tend-ink/80 backdrop-blur-sm p-4"
          onClick={() => setRedeemTarget(null)}
        >
          <TendCard
            className="w-full max-w-[580px] p-6 border-tend-border flex flex-col gap-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <ModalHeader
              title={`Redeem from ${redeemTarget.name}`}
              subtitle="Burn shares for USDC or the 4 underlying tokens"
              onClose={() => setRedeemTarget(null)}
            />

            <SegmentedTabs
              options={[
                { value: "cash", label: "Receive USDC (Cash)" },
                { value: "tokens", label: "Receive 4 tokens" },
              ]}
              value={redeemMode}
              onChange={setRedeemMode}
            />

            {/* Shares input */}
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between text-[13px] text-tend-muted">
                <span>Shares to redeem</span>
                <span className="tabular-nums">
                  Held: {redeemTarget.shares.toLocaleString()}.00 shares
                </span>
              </div>
              <TendPanel className="flex items-center justify-between px-4 py-3">
                <input
                  type="number"
                  min={0}
                  max={redeemTarget.shares}
                  value={redeemSharesInput}
                  onChange={(e) => setRedeemSharesInput(e.target.value)}
                  className="w-full bg-transparent text-[28px] font-semibold text-tend-text outline-none tabular-nums"
                />
                <span className="rounded-full bg-tend-chip border border-tend-border px-3 py-1.5 font-ui text-[13px] font-semibold text-tend-text">
                  SHARES
                </span>
              </TendPanel>
              <div className="grid grid-cols-4 gap-2">
                {[0.25, 0.5, 0.75, 1].map((frac) => {
                  const targetSh = Math.round(redeemTarget.shares * frac);
                  const active = sharesToRedeem === targetSh;
                  return (
                    <button
                      key={frac}
                      type="button"
                      onClick={() => setRedeemSharesInput(String(targetSh))}
                      className={`rounded-full py-1.5 text-[12px] font-medium border transition cursor-pointer ${
                        active
                          ? "bg-tend-accent border-tend-accent text-tend-ink font-semibold"
                          : "bg-tend-chip border-tend-border text-tend-muted hover:text-tend-text"
                      }`}
                    >
                      {frac === 1 ? "Max (100%)" : `${frac * 100}%`}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* HWM Performance Fee & Payout Preview */}
            <TendPanel className="p-4 flex flex-col gap-2.5">
              <KeyValueRow
                label="Personal HWM → Current share price"
                value={`${redeemTarget.hwm.toFixed(3)} → ${redeemTarget.sharePrice.toFixed(3)} USDC`}
                tone={redeemTarget.aboveHwm ? "accent" : "muted"}
              />
              <KeyValueRow
                label={`Gross value (${sharesToRedeem.toLocaleString()} shares)`}
                value={`${grossUsdc.toFixed(2)} USDC`}
              />
              <KeyValueRow
                label="Performance fee (10% on gain > HWM)"
                value={
                  perfFeeUsdc > 0
                    ? `-${feeShares.toFixed(2)} shares (-$${perfFeeUsdc.toFixed(2)})`
                    : "0 shares ($0.00 · protected)"
                }
                tone={perfFeeUsdc > 0 ? "warning" : "accent"}
              />

              <hr className="border-tend-border/55 my-1" />

              {redeemMode === "cash" ? (
                <>
                  <KeyValueRow
                    label={
                      <span className="text-[15px] font-semibold text-tend-text">
                        You receive ({netShares.toFixed(2)} net shares)
                      </span>
                    }
                    value={
                      <span className="text-[18px] font-semibold">
                        ≈ {netUsdc.toFixed(2)} USDC
                      </span>
                    }
                    tone="accent"
                  />
                  <KeyValueRow
                    label="Minimum (0.5% slippage)"
                    value={`${minUsdc.toFixed(2)} USDC`}
                    tone="muted"
                  />
                </>
              ) : (
                <div className="flex flex-col gap-2">
                  <p className="text-[13px] font-semibold text-tend-text">
                    Estimated 4-token payout ({netShares.toFixed(2)} net shares)
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {redeemTarget.assets.map((asset, idx) => (
                      <div
                        key={asset.ticker}
                        className="flex items-center justify-between rounded-[8px] bg-tend-bg border border-tend-border px-3 py-2 text-[12px]"
                      >
                        <span className="inline-flex items-center gap-1.5 font-medium text-tend-text">
                          <span
                            className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[idx]}`}
                          />
                          {asset.ticker}
                        </span>
                        <span className="text-tend-accent tabular-nums">
                          ≈ ${((netUsdc * asset.weightPct) / 100).toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </TendPanel>

            <div className="flex flex-col items-center gap-2">
              <PillButton variant="primary" size="md" fullWidth className="h-[46px]">
                {redeemMode === "cash"
                  ? `Redeem ${sharesToRedeem.toLocaleString()} shares for USDC`
                  : `Redeem ${sharesToRedeem.toLocaleString()} shares for 4 tokens`}
              </PillButton>
              <p className="text-[12px] text-tend-muted text-center">
                Partial redeem keeps your personal HWM ({redeemTarget.hwm.toFixed(3)}{" "}
                USDC) unchanged on remaining shares
              </p>
            </div>
          </TendCard>
        </div>
      )}
    </div>
  );
}
