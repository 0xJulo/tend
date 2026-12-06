"use client";

import { decodeTendError } from "@/lib/solana/errors";

interface TxBannerProps {
  isPending: boolean;
  signature?: string | null;
  error?: unknown;
  pendingLabel?: string;
  successLabel?: string;
  onDismiss?: () => void;
}

/**
 * Compact inline transaction status banner (pending / confirmed with Devnet
 * Explorer link / decoded TendError).
 */
export function TxBanner({
  isPending,
  signature,
  error,
  pendingLabel = "Approve in wallet & confirming on Devnet…",
  successLabel = "Transaction confirmed on Devnet",
  onDismiss,
}: TxBannerProps) {
  if (!isPending && !signature && !error) return null;

  if (isPending) {
    return (
      <div
        role="status"
        className="w-full rounded-[12px] bg-tend-panel border border-tend-border px-3.5 py-2.5 flex items-center gap-2.5 text-[13px] text-tend-text"
      >
        <span className="h-2 w-2 shrink-0 rounded-full bg-tend-accent animate-pulse" />
        <span>{pendingLabel}</span>
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="w-full rounded-[12px] bg-tend-warn-bg border border-tend-warn/40 px-3.5 py-2.5 flex items-start justify-between gap-3 text-[13px] text-tend-warn"
      >
        <span className="leading-snug">{decodeTendError(error)}</span>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss error"
            className="shrink-0 text-tend-warn/70 hover:text-tend-warn transition cursor-pointer"
          >
            ✕
          </button>
        )}
      </div>
    );
  }

  if (signature) {
    const explorerUrl = `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
    return (
      <div
        role="status"
        className="w-full rounded-[12px] bg-tend-accent/10 border border-tend-accent/40 px-3.5 py-2.5 flex items-center justify-between gap-3 text-[13px]"
      >
        <div className="min-w-0 flex flex-col gap-0.5">
          <span className="font-medium text-tend-accent">✓ {successLabel}</span>
          <a
            href={explorerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[12px] text-tend-text/80 hover:text-tend-text underline underline-offset-2 truncate"
          >
            View on Solana Explorer ↗
          </a>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notice"
            className="shrink-0 text-tend-muted hover:text-tend-text transition cursor-pointer"
          >
            ✕
          </button>
        )}
      </div>
    );
  }

  return null;
}
