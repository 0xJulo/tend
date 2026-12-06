"use client";

import { useState } from "react";
import { TendPanel } from "@/components/ui/TendCard";
import { PillButton } from "@/components/ui/PillButton";
import { SegmentedTabs } from "@/components/ui/SegmentedTabs";
import { KeyValueRow } from "@/components/ui/KeyValueRow";
import { TEND_ASSET_COLORS } from "@/components/ui/AllocationBar";
import { TxBanner } from "@/components/ui/TxBanner";
import type { Config } from "@/generated";
import type { PortfolioPosition } from "@/hooks/useTendData";
import { useRedeemCash, useRedeemTokens } from "@/hooks/useTendActions";
import { PRICE_SCALE } from "@/generated/constants/tend";
import {
  applySlippageFloor,
  assetValueFloor,
  calcPerformanceFee,
  fromBaseUnits,
  mulDivFloor,
  proRataTokensFloor,
  toBaseUnits,
} from "@/lib/solana/math";

/** Formats a 6-decimal BigInt share amount cleanly without trailing zeros so Max redeems 100% with 0 dust. */
function formatExactBaseUnits(base: bigint): string {
  if (base <= 0n) return "0";
  const whole = base / 1_000_000n;
  const frac = (base % 1_000_000n)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

interface RedeemPanelProps {
  position: PortfolioPosition;
  config?: Config;
  initialMode?: "cash" | "tokens";
}

/**
 * Reusable live Redeem widget supporting both `IX-06 redeem_cash` (Test USDC)
 * and `IX-07 redeem_tokens` (4 underlying basket tokens) with exact BigInt
 * High-Water Mark performance fee math.
 */
export function RedeemPanel({
  position,
  config,
  initialMode = "cash",
}: RedeemPanelProps) {
  const { vault } = position;
  const redeemCash = useRedeemCash();
  const redeemTokens = useRedeemTokens();

  const [mode, setMode] = useState<"cash" | "tokens">(initialMode);
  const [sharesInput, setSharesInput] = useState(() =>
    formatExactBaseUnits(position.sharesBase),
  );

  const isPending = redeemCash.isPending || redeemTokens.isPending;
  const activeResult = mode === "cash" ? redeemCash.data : redeemTokens.data;
  const activeError = mode === "cash" ? redeemCash.error : redeemTokens.error;

  const perfFeeBps = config?.performanceFeeBps ?? 1000;
  const treasuryShareBps = config?.treasuryPerfShareBps ?? 2000;

  const parsedSharesBase = toBaseUnits(sharesInput, 6);
  const exceedsHeld = parsedSharesBase > position.sharesBase;
  const effectiveSharesBase = exceedsHeld
    ? position.sharesBase
    : parsedSharesBase;

  const { feeShares } =
    !position.isFeeExempt && position.hasUserPosition
      ? calcPerformanceFee(
          effectiveSharesBase,
          vault.sharePriceBase,
          position.hwmBase,
          perfFeeBps,
          treasuryShareBps,
        )
      : { feeShares: 0n };

  const netSharesBase =
    effectiveSharesBase > feeShares ? effectiveSharesBase - feeShares : 0n;

  const grossUsdcBase = mulDivFloor(
    effectiveSharesBase,
    vault.sharePriceBase,
    PRICE_SCALE,
  );
  const feeUsdcBase = mulDivFloor(feeShares, vault.sharePriceBase, PRICE_SCALE);

  // Exact pro-rata payout mirroring `redeem_cash.rs` and `redeem_tokens.rs`
  const assetPayouts = vault.assets.map((asset) => {
    const tokenOutBase = proRataTokensFloor(
      asset.balanceBase,
      netSharesBase,
      vault.shareSupplyBase,
    );
    const valueUsdcBase = assetValueFloor(
      tokenOutBase,
      asset.priceUsdcBase,
      asset.decimals,
    );
    return {
      asset,
      tokenOutBase,
      tokenOutUi: fromBaseUnits(tokenOutBase, asset.decimals),
      valueUsdcBase,
      valueUsdc: fromBaseUnits(valueUsdcBase, 6),
    };
  });

  const exactCashOutBase = assetPayouts.reduce(
    (sum, item) => sum + item.valueUsdcBase,
    0n,
  );
  const minCashOutBase = applySlippageFloor(exactCashOutBase, 50);

  const canRedeem =
    !isPending &&
    parsedSharesBase > 0n &&
    !exceedsHeld &&
    position.sharesBase > 0n;

  function resetStatuses() {
    if (redeemCash.data || redeemCash.error) redeemCash.reset();
    if (redeemTokens.data || redeemTokens.error) redeemTokens.reset();
  }

  function handleModeChange(next: "cash" | "tokens") {
    setMode(next);
    resetStatuses();
  }

  function handleInputChange(next: string) {
    setSharesInput(next);
    resetStatuses();
  }

  function handleFraction(numerator: bigint, denominator: bigint) {
    const target =
      numerator === denominator
        ? position.sharesBase
        : (position.sharesBase * numerator) / denominator;
    handleInputChange(formatExactBaseUnits(target));
  }

  function handleRedeem() {
    if (!canRedeem) return;
    if (mode === "cash") {
      redeemCash.mutate({
        vault,
        sharesBase: parsedSharesBase,
        minUsdcOut: minCashOutBase,
        hasUserPosition: position.hasUserPosition,
        config,
      });
    } else {
      redeemTokens.mutate({
        vault,
        sharesBase: parsedSharesBase,
        hasUserPosition: position.hasUserPosition,
        config,
      });
    }
  }

  const ctaLabel = isPending
    ? "Confirming redemption…"
    : parsedSharesBase <= 0n
      ? "Enter shares to redeem"
      : exceedsHeld
        ? "Exceeds shares held"
        : mode === "cash"
          ? `Redeem ${fromBaseUnits(parsedSharesBase).toFixed(2)} shares for Test USDC`
          : `Redeem ${fromBaseUnits(parsedSharesBase).toFixed(2)} shares for 4 tokens`;

  return (
    <div className="flex flex-col gap-5">
      <SegmentedTabs
        options={[
          { value: "cash", label: "Receive Test USDC" },
          { value: "tokens", label: "Receive 4 tokens" },
        ]}
        value={mode}
        onChange={handleModeChange}
      />

      {/* Shares input */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between text-[13px] text-tend-muted">
          <span>Shares to redeem</span>
          <span className="tabular-nums">
            Held: {position.sharesUi.toLocaleString(undefined, { maximumFractionDigits: 4 })} shares
          </span>
        </div>
        <TendPanel className="flex items-center justify-between px-4 py-3">
          <input
            type="number"
            min="0"
            step="any"
            disabled={isPending}
            value={sharesInput}
            onChange={(e) => handleInputChange(e.target.value)}
            className="w-full bg-transparent text-[28px] font-semibold text-tend-text outline-none tabular-nums disabled:opacity-60"
            placeholder="0"
          />
          <span className="shrink-0 rounded-full bg-tend-chip border border-tend-border px-3 py-1.5 font-ui text-[13px] font-semibold text-tend-text">
            SHARES
          </span>
        </TendPanel>
        <div className="grid grid-cols-4 gap-2">
          {(
            [
              { label: "25%", num: 1n, den: 4n },
              { label: "50%", num: 1n, den: 2n },
              { label: "75%", num: 3n, den: 4n },
              { label: "Max (100%)", num: 1n, den: 1n },
            ] as const
          ).map((btn) => {
            const target =
              btn.num === btn.den
                ? position.sharesBase
                : (position.sharesBase * btn.num) / btn.den;
            const active = parsedSharesBase > 0n && parsedSharesBase === target;
            return (
              <button
                key={btn.label}
                type="button"
                disabled={isPending || position.sharesBase === 0n}
                onClick={() => handleFraction(btn.num, btn.den)}
                className={`rounded-full py-1.5 text-[12px] font-medium border transition cursor-pointer disabled:opacity-40 ${
                  active
                    ? "bg-tend-accent border-tend-accent text-tend-ink font-semibold"
                    : "bg-tend-chip border-tend-border text-tend-muted hover:text-tend-text"
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* HWM Performance Fee & Payout Preview */}
      <TendPanel className="p-4 flex flex-col gap-2.5">
        <KeyValueRow
          label={
            position.isFeeExempt
              ? "Fee status"
              : "Personal HWM → Current share price"
          }
          value={
            position.isFeeExempt
              ? "Creator / Treasury (0% fee)"
              : `${position.hwm.toFixed(3)} → ${vault.sharePrice.toFixed(3)} USDC`
          }
          tone={position.aboveHwm || position.isFeeExempt ? "accent" : "muted"}
        />
        <KeyValueRow
          label={`Gross value (${fromBaseUnits(effectiveSharesBase).toFixed(2)} shares)`}
          value={`${fromBaseUnits(grossUsdcBase).toFixed(2)} Test USDC`}
        />
        <KeyValueRow
          label={`Performance fee (${(perfFeeBps / 100).toFixed(0)}% on gain > HWM)`}
          value={
            feeShares > 0n
              ? `-${fromBaseUnits(feeShares).toFixed(2)} sh (-$${fromBaseUnits(feeUsdcBase).toFixed(2)})`
              : position.isFeeExempt
                ? "0 shares (exempt)"
                : "0 shares ($0.00 · protected)"
          }
          tone={feeShares > 0n ? "warning" : "accent"}
        />

        <hr className="border-tend-border/55 my-1" />

        {mode === "cash" ? (
          <>
            <KeyValueRow
              label={
                <span className="text-[15px] font-semibold text-tend-text">
                  You receive ({fromBaseUnits(netSharesBase).toFixed(2)} net sh)
                </span>
              }
              value={
                <span className="text-[18px] font-semibold">
                  ≈ {fromBaseUnits(exactCashOutBase).toFixed(2)} Test USDC
                </span>
              }
              tone="accent"
            />
            <KeyValueRow
              label="Minimum (0.5% slippage)"
              value={`${fromBaseUnits(minCashOutBase).toFixed(2)} Test USDC`}
              tone="muted"
            />
          </>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-[13px] font-semibold text-tend-text">
              Exact 4-token payout ({fromBaseUnits(netSharesBase).toFixed(2)}{" "}
              net shares)
            </p>
            <div className="grid grid-cols-2 gap-2">
              {assetPayouts.map((item, idx) => (
                <div
                  key={item.asset.mint}
                  className="flex flex-col gap-0.5 rounded-[8px] bg-tend-bg border border-tend-border px-3 py-2 text-[12px]"
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-medium text-tend-text">
                      <span
                        className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[idx]}`}
                      />
                      {item.asset.symbol}
                    </span>
                    <span className="text-tend-accent font-medium tabular-nums">
                      {item.tokenOutUi.toLocaleString(undefined, {
                        maximumFractionDigits: 4,
                      })}
                    </span>
                  </div>
                  <span className="text-[11px] text-tend-muted text-right tabular-nums">
                    ≈ ${item.valueUsdc.toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </TendPanel>

      <div className="flex flex-col items-center gap-2.5">
        <PillButton
          variant="primary"
          size="md"
          fullWidth
          className="h-[46px]"
          disabled={!canRedeem}
          onClick={handleRedeem}
        >
          {ctaLabel}
        </PillButton>

        <TxBanner
          isPending={isPending}
          signature={activeResult?.signature}
          error={activeError}
          pendingLabel={
            mode === "cash"
              ? "Approve Test USDC redemption in wallet…"
              : "Approve 4-token redemption in wallet…"
          }
          successLabel={
            activeResult?.mode === "tokens"
              ? `Redeemed ${fromBaseUnits(activeResult.sharesBase).toFixed(2)} shares for 4 tokens`
              : `Redeemed ${fromBaseUnits(activeResult?.sharesBase ?? 0n).toFixed(2)} shares for Test USDC`
          }
          onDismiss={resetStatuses}
        />

        <p className="text-[12px] text-tend-muted text-center">
          {position.isFeeExempt
            ? "Creator & treasury wallets are exempt from performance fees"
            : `Partial redeem keeps your personal HWM (${position.hwm.toFixed(3)} USDC) unchanged on remaining shares`}
        </p>
      </div>
    </div>
  );
}
