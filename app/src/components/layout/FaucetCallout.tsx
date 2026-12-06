"use client";

import { useState } from "react";
import { useClient } from "@solana/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useConnectedWallet,
  WalletReadyGate,
} from "@solana/kit-plugin-wallet/react";
import type { AppClient } from "@/lib/solana/client";
import { PillButton } from "@/components/ui/PillButton";

function FaucetCalloutInner() {
  const client = useClient<AppClient>();
  const queryClient = useQueryClient();
  const connected = useConnectedWallet(client);

  const [state, setState] = useState<"idle" | "loading" | "done" | "error">(
    "idle",
  );
  const [message, setMessage] = useState<string | null>(null);

  async function handleClaim() {
    if (!connected) {
      setState("error");
      setMessage("Connect your Devnet wallet above first.");
      setTimeout(() => {
        setState("idle");
        setMessage(null);
      }, 3000);
      return;
    }

    setState("loading");
    setMessage(null);
    try {
      const res = await fetch("/api/faucet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wallet: connected.account.address }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Faucet request failed");
      }
      setState("done");
      await queryClient.invalidateQueries({
        queryKey: ["tend", "usdc-balance"],
      });
      setTimeout(() => setState("idle"), 2500);
    } catch (err) {
      setState("error");
      setMessage(
        err instanceof Error ? err.message : "Could not claim tendUSDC",
      );
      setTimeout(() => {
        setState("idle");
        setMessage(null);
      }, 4000);
    }
  }

  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-2rem)]">
      <div className="rounded-[20px] bg-tend-card/95 backdrop-blur-md border border-tend-border shadow-[0_12px_36px_rgba(0,0,0,0.45)] px-5 py-3 flex flex-col gap-1.5">
        <div className="flex flex-wrap sm:flex-nowrap items-center justify-center gap-3 sm:gap-4">
          <span className="text-[14px] font-medium text-tend-text whitespace-nowrap">
            Get some tendUSDC to begin interacting with Tend
          </span>
          <PillButton
            variant="primary"
            size="sm"
            disabled={state === "loading"}
            onClick={handleClaim}
            className="shrink-0"
          >
            {state === "loading"
              ? "Minting…"
              : state === "done"
                ? "✓ +1000 tendUSDC"
                : "1000 tendUSDC"}
          </PillButton>
        </div>
        {state === "error" && message && (
          <p className="text-[12px] text-tend-warn text-center leading-snug">
            {message}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Floating bottom-center Devnet faucet callout that stays anchored above the
 * bottom edge of the viewport across all routes.
 */
export function FaucetCallout() {
  const client = useClient<AppClient>();
  return (
    <WalletReadyGate client={client} fallback={null}>
      <FaucetCalloutInner />
    </WalletReadyGate>
  );
}
