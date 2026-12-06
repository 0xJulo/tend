import {
  BPS_DENOMINATOR,
  EPOCH_SECONDS,
  PRICE_SCALE,
  VIRTUAL_ASSETS,
  VIRTUAL_SHARES,
} from "@/generated/constants/tend";

const BPS_DENOM = BigInt(BPS_DENOMINATOR);

/** Computes `10^decimals` in BigInt. */
export function pow10(decimals: number): bigint {
  return 10n ** BigInt(decimals);
}

/** `floor(a * b / denominator)` — mirrors `math::mul_div_floor`. */
export function mulDivFloor(a: bigint, b: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) return 0n;
  return (a * b) / denominator;
}

/** `ceil(a * b / denominator)` — mirrors `math::mul_div_ceil`. */
export function mulDivCeil(a: bigint, b: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) return 0n;
  return (a * b + (denominator - 1n)) / denominator;
}

/** `floor(balance * price / 10^decimals)` in USDC base units (6 dec). */
export function assetValueFloor(
  balance: bigint,
  price: bigint,
  decimals: number,
): bigint {
  return mulDivFloor(balance, price, pow10(decimals));
}

/** `ceil(balance * price / 10^decimals)` in USDC base units (6 dec). */
export function assetValueCeil(
  balance: bigint,
  price: bigint,
  decimals: number,
): bigint {
  return mulDivCeil(balance, price, pow10(decimals));
}

/**
 * Current share price in USDC base units per whole share (`PRICE_SCALE = 1_000_000`),
 * including the `H-1` ERC-4626 virtual shares/assets offset.
 * An empty vault (`0 / 0`) starts cleanly at `1_000_000n` (1.000000 USDC).
 */
export function calcSharePrice(
  vaultValueUsdc: bigint,
  totalShares: bigint,
): bigint {
  const effValue = vaultValueUsdc + VIRTUAL_ASSETS;
  const effShares = totalShares + VIRTUAL_SHARES;
  return mulDivFloor(effValue, PRICE_SCALE, effShares);
}

/**
 * Deposit fee rounded UP (`ceil`) + remaining `netDeposit`.
 * Mirrors `math::calc_deposit_fee` (`REQ-10`, `REQ-34`, `REQ-49`).
 */
export function calcDepositFee(
  amountUsdc: bigint,
  depositFeeBps: number,
): { depositFee: bigint; netDeposit: bigint } {
  const depositFee = mulDivCeil(amountUsdc, BigInt(depositFeeBps), BPS_DENOM);
  const netDeposit = amountUsdc > depositFee ? amountUsdc - depositFee : 0n;
  return { depositFee, netDeposit };
}

/** Target USDC slice for a single asset: `floor(totalUsdc * weightBps / 10_000)`. */
export function weightSliceFloor(totalUsdc: bigint, weightBps: number): bigint {
  return mulDivFloor(totalUsdc, BigInt(weightBps), BPS_DENOM);
}

/**
 * Expected shares minted for a deposit using `H-1` virtual offsets.
 * Mirrors `math::calc_shares_to_mint` (`REQ-16`, `REQ-17`).
 */
export function calcSharesToMint(
  addedValueUsdc: bigint,
  totalShares: bigint,
  vaultValueBeforeCeil: bigint,
): bigint {
  const effShares = totalShares + VIRTUAL_SHARES;
  const effValue = vaultValueBeforeCeil + VIRTUAL_ASSETS;
  return mulDivFloor(addedValueUsdc, effShares, effValue);
}

/**
 * Performance fee split in share base units (`ceil` total, `floor` treasury, remainder creator).
 * Returns zeroes when `currentPrice <= hwm` (`REQ-51`, `REQ-52`, `REQ-57`).
 */
export function calcPerformanceFee(
  targetShares: bigint,
  currentPrice: bigint,
  hwm: bigint,
  performanceFeeBps: number,
  treasuryPerfShareBps: number,
): {
  feeShares: bigint;
  creatorFeeShares: bigint;
  treasuryFeeShares: bigint;
} {
  if (targetShares <= 0n || performanceFeeBps <= 0 || currentPrice <= hwm) {
    return { feeShares: 0n, creatorFeeShares: 0n, treasuryFeeShares: 0n };
  }
  const gain = currentPrice - hwm;
  const numerator = targetShares * gain;
  const denominator = currentPrice * BPS_DENOM;

  const feeShares = mulDivCeil(
    numerator,
    BigInt(performanceFeeBps),
    denominator,
  );
  const treasuryFeeShares = mulDivFloor(
    feeShares,
    BigInt(treasuryPerfShareBps),
    BPS_DENOM,
  );
  const creatorFeeShares = feeShares - treasuryFeeShares;
  return { feeShares, creatorFeeShares, treasuryFeeShares };
}

/** Pro-rata underlying token slice on redemption (`REQ-26`, `H-1`). */
export function proRataTokensFloor(
  vaultBalance: bigint,
  netShares: bigint,
  totalSharesBefore: bigint,
): bigint {
  return mulDivFloor(vaultBalance, netShares, totalSharesBefore + VIRTUAL_SHARES);
}

/** Thursday 00:00 UTC epoch index (`floor(unixSec / 604_800)`). */
export function currentEpoch(unixSeconds: number): bigint {
  return BigInt(Math.floor(unixSeconds)) / EPOCH_SECONDS;
}

/** Seconds remaining until the next Thursday 00:00 UTC epoch boundary. */
export function secondsUntilNextThursday(unixSeconds: number): number {
  const epochSec = Number(EPOCH_SECONDS);
  const rem = unixSeconds % epochSec;
  return rem === 0 ? epochSec : epochSec - rem;
}

/** Formats a duration in seconds as `1d 11h 42m` or `45m`. */
export function formatDurationShort(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(clamped / 86_400);
  const hours = Math.floor((clamped % 86_400) / 3_600);
  const mins = Math.floor((clamped % 3_600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

/** Converts 6-decimal base units (USDC or shares) to a JS number for display. */
export function fromBaseUnits(amount: bigint, decimals = 6): number {
  return Number(amount) / 10 ** decimals;
}

/** Converts a user decimal string (e.g. "100.50") to 6-decimal BigInt base units. */
export function toBaseUnits(input: string, decimals = 6): bigint {
  const cleaned = input.trim().replace(/,/g, "");
  if (!cleaned || !/^\d+(\.\d*)?$/.test(cleaned)) return 0n;
  const [whole, frac = ""] = cleaned.split(".");
  const paddedFrac = frac.slice(0, decimals).padEnd(decimals, "0");
  return BigInt(whole || "0") * pow10(decimals) + BigInt(paddedFrac || "0");
}

/** Applies slippage tolerance in bps (e.g. `50` = 0.50% -> `floor(amount * 9950 / 10000)`). */
export function applySlippageFloor(amount: bigint, slippageBps = 50): bigint {
  return mulDivFloor(amount, BPS_DENOM - BigInt(slippageBps), BPS_DENOM);
}
