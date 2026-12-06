import {
  TEND_ERROR__ASSET_NOT_APPROVED,
  TEND_ERROR__COOLDOWN_ACTIVE,
  TEND_ERROR__DUPLICATE_ASSET,
  TEND_ERROR__EPOCH_ALREADY_SETTLED,
  TEND_ERROR__FEE_EXEMPT_ACCOUNT,
  TEND_ERROR__INSUFFICIENT_RESERVE,
  TEND_ERROR__INSUFFICIENT_SHARES,
  TEND_ERROR__INVALID_ASSET_ACCOUNT,
  TEND_ERROR__INVALID_COOLDOWN,
  TEND_ERROR__INVALID_FEE_CONFIG,
  TEND_ERROR__INVALID_PRICE_FEED,
  TEND_ERROR__INVALID_TREASURY_ACCOUNT,
  TEND_ERROR__INVALID_WEIGHTS,
  TEND_ERROR__MATH_OVERFLOW,
  TEND_ERROR__MISSING_USER_POSITION,
  TEND_ERROR__NOT_ADMIN,
  TEND_ERROR__NOT_VAULT_CREATOR,
  TEND_ERROR__REBALANCE_VALUE_LOSS,
  TEND_ERROR__SLIPPAGE_EXCEEDED,
  TEND_ERROR__WRONG_ASSET_COUNT,
  TEND_ERROR__ZERO_AMOUNT,
  TEND_ERROR__ZERO_BALANCE,
  TEND_ERROR__ZERO_PRICE,
  TEND_ERROR__ZERO_SHARES,
} from "@/generated/errors/tend";

/**
 * Production-safe TendError messages (Codama strips generated messages when
 * `NODE_ENV === "production"`).
 */
const TEND_ERROR_MESSAGES: Record<number, string> = {
  [TEND_ERROR__NOT_ADMIN]: "Only the platform admin can perform this action.",
  [TEND_ERROR__INVALID_FEE_CONFIG]: "Fee settings exceed the allowed protocol limits.",
  [TEND_ERROR__INVALID_COOLDOWN]: "Rebalance cooldown is out of the allowed range.",
  [TEND_ERROR__WRONG_ASSET_COUNT]: "A Creator 4 vault must contain exactly 4 assets.",
  [TEND_ERROR__DUPLICATE_ASSET]: "Each of the 4 vault assets must be distinct.",
  [TEND_ERROR__ASSET_NOT_APPROVED]: "One of the selected assets is not approved or has been removed.",
  [TEND_ERROR__INVALID_WEIGHTS]: "All 4 weights must be above 0% and total exactly 100%.",
  [TEND_ERROR__INVALID_PRICE_FEED]: "Asset price feed did not match its approved oracle.",
  [TEND_ERROR__ZERO_PRICE]: "One of the vault assets currently has a zero price.",
  [TEND_ERROR__INSUFFICIENT_RESERVE]: "Devnet reserve doesn't have enough liquidity for this swap.",
  [TEND_ERROR__INVALID_ASSET_ACCOUNT]: "Derived vault or reserve token account did not match.",
  [TEND_ERROR__INVALID_TREASURY_ACCOUNT]: "Treasury USDC account did not match platform config.",
  [TEND_ERROR__ZERO_AMOUNT]: "Amount must be greater than zero.",
  [TEND_ERROR__SLIPPAGE_EXCEEDED]: "Output fell below your slippage minimum — try again.",
  [TEND_ERROR__ZERO_SHARES]: "Deposit is too small to mint any shares.",
  [TEND_ERROR__INSUFFICIENT_SHARES]: "You don't hold enough vault shares for that redemption.",
  [TEND_ERROR__MISSING_USER_POSITION]: "User position account is missing for this vault.",
  [TEND_ERROR__NOT_VAULT_CREATOR]: "Only this vault's creator can rebalance its weights.",
  [TEND_ERROR__COOLDOWN_ACTIVE]: "Rebalance cooldown hasn't finished yet.",
  [TEND_ERROR__REBALANCE_VALUE_LOSS]: "Rebalance would reduce vault value by more than 1%.",
  [TEND_ERROR__FEE_EXEMPT_ACCOUNT]: "Creator and treasury wallets are exempt from performance fees.",
  [TEND_ERROR__EPOCH_ALREADY_SETTLED]: "This position is already settled for the current Thursday epoch.",
  [TEND_ERROR__ZERO_BALANCE]: "Target wallet currently holds zero shares in this vault.",
  [TEND_ERROR__MATH_OVERFLOW]: "Arithmetic overflow while calculating vault values.",
};

/**
 * Extracts a human-readable message from a failed Kit / Wallet Standard / Tend error.
 */
export function decodeTendError(err: unknown): string {
  if (!err) return "Something went wrong.";

  const msg = err instanceof Error ? err.message : String(err);

  // Wallet cancellation
  if (/user rejected|rejected the request|cancelled|canceled/i.test(msg)) {
    return "Transaction cancelled in wallet.";
  }

  // Missing Devnet SOL for fees / PDA rent
  if (
    /Attempt to debit an account but found no record of a prior credit|insufficient lamports|InsufficientFundsForFee|AccountNotFound/i.test(
      msg,
    )
  ) {
    return "Your browser wallet needs a small amount of Devnet SOL to pay transaction fees and rent.";
  }

  // SPL Token insufficient funds
  if (/insufficient funds/i.test(msg)) {
    return "Insufficient token balance for this transaction.";
  }

  // Blockhash expiry
  if (/blockhash not found|block height exceeded/i.test(msg)) {
    return "Transaction expired before confirmation — please try again.";
  }

  // Try structured Kit SolanaError context code and simulation logs
  if (typeof err === "object" && err !== null) {
    const obj = err as {
      context?: { code?: unknown; logs?: unknown };
      cause?: unknown;
    };
    const maybeCtx = obj.context;
    if (maybeCtx && typeof maybeCtx.code === "number") {
      if (TEND_ERROR_MESSAGES[maybeCtx.code]) {
        return TEND_ERROR_MESSAGES[maybeCtx.code];
      }
    }
    if (maybeCtx && Array.isArray(maybeCtx.logs)) {
      const joinedLogs = maybeCtx.logs.join("\n");
      const logHex = joinedLogs.match(
        /custom program error:\s*0x([0-9a-fA-F]+)/i,
      );
      if (logHex) {
        const code = Number.parseInt(logHex[1], 16);
        if (TEND_ERROR_MESSAGES[code]) return TEND_ERROR_MESSAGES[code];
      }
      if (/insufficient funds/i.test(joinedLogs)) {
        return "Insufficient token balance for this transaction.";
      }
    }
    const cause = obj.cause;
    if (cause && cause !== err) {
      const decodedCause = decodeTendError(cause);
      if (decodedCause !== "Something went wrong.") return decodedCause;
    }
  }

  // Fallback regex for hex or decimal custom program error codes in RPC logs
  const hexMatch = msg.match(/custom program error:\s*0x([0-9a-fA-F]+)/i);
  if (hexMatch) {
    const code = Number.parseInt(hexMatch[1], 16);
    if (TEND_ERROR_MESSAGES[code]) return TEND_ERROR_MESSAGES[code];
  }
  const decMatch = msg.match(/Custom\((\d+)\)/);
  if (decMatch) {
    const code = Number.parseInt(decMatch[1], 10);
    if (TEND_ERROR_MESSAGES[code]) return TEND_ERROR_MESSAGES[code];
  }

  return msg.length > 180 ? `${msg.slice(0, 177)}…` : msg;
}
