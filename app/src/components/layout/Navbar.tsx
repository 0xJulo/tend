"use client";

import { Suspense, useState, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useClient } from "@solana/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useConnect,
  useConnectedWallet,
  useDisconnect,
  useWallets,
  WalletReadyGate,
} from "@solana/kit-plugin-wallet/react";
import type { AppClient } from "@/lib/solana/client";
import { TendMark } from "@/components/ui/TendMark";

const NAV_LINKS = [
  { href: "/", label: "Discover" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/create", label: "Create vault" },
] as const;

function shortenAddress(addr: string) {
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}

function WalletButton() {
  const client = useClient<AppClient>();
  const queryClient = useQueryClient();
  const wallets = useWallets(client);
  const connected = useConnectedWallet(client);
  const { dispatch: connect, isRunning: isConnecting } = useConnect(client);
  const { dispatch: disconnect, isRunning: isDisconnecting } =
    useDisconnect(client);

  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [faucetState, setFaucetState] = useState<
    "idle" | "loading" | "done" | "error"
  >("idle");
  const [faucetError, setFaucetError] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  async function handleClaimFaucet(walletAddress: string) {
    setFaucetState("loading");
    setFaucetError(null);
    try {
      const res = await fetch("/api/faucet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wallet: walletAddress }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Faucet request failed");
      }
      setFaucetState("done");
      await queryClient.invalidateQueries({ queryKey: ["tend", "usdc-balance"] });
      setTimeout(() => setFaucetState("idle"), 2500);
    } catch (err) {
      setFaucetState("error");
      setFaucetError(
        err instanceof Error ? err.message : "Could not claim Test USDC",
      );
      setTimeout(() => {
        setFaucetState("idle");
        setFaucetError(null);
      }, 4000);
    }
  }

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  if (connected) {
    const addr = connected.account.address;
    return (
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          disabled={faucetState === "loading"}
          onClick={() => handleClaimFaucet(addr)}
          title={faucetError ?? "Mint 1,000 Devnet Test USDC to your wallet"}
          className={`hidden sm:inline-flex h-10 items-center justify-center rounded-full border px-3.5 font-ui text-[12px] font-semibold transition cursor-pointer disabled:opacity-60 ${
            faucetState === "done"
              ? "bg-tend-accent border-tend-accent text-tend-ink"
              : faucetState === "error"
                ? "bg-tend-warn-bg border-tend-warn/50 text-tend-warn"
                : "bg-tend-chip border-tend-border text-tend-accent hover:bg-tend-chip-active"
          }`}
        >
          {faucetState === "loading"
            ? "Minting…"
            : faucetState === "done"
              ? "✓ +1,000 Test USDC"
              : faucetState === "error"
                ? "Faucet error"
                : "+ 1,000 Test USDC"}
        </button>

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-tend-chip border border-tend-border px-4 font-ui text-[13px] font-semibold text-tend-text hover:bg-tend-chip-active transition cursor-pointer"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-tend-accent" />
            <span className="tabular-nums">{shortenAddress(addr)}</span>
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-2 w-60 rounded-[14px] bg-tend-card border border-tend-border p-2 shadow-2xl z-50">
              <div className="px-3 py-2 border-b border-tend-border/60">
                <p className="text-[11px] font-ui text-tend-muted">
                  Connected via {connected.wallet.name}
                </p>
                <p className="text-[13px] font-medium text-tend-text tabular-nums truncate mt-0.5">
                  {shortenAddress(addr)}
                </p>
              </div>
              <button
                type="button"
                disabled={faucetState === "loading"}
                onClick={() => handleClaimFaucet(addr)}
                className="mt-1 flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-[13px] font-medium text-tend-accent hover:bg-tend-panel transition cursor-pointer disabled:opacity-60"
              >
                <span>
                  {faucetState === "loading"
                    ? "Minting Test USDC…"
                    : faucetState === "done"
                      ? "✓ Minted 1,000 Test USDC"
                      : "Claim 1,000 Test USDC"}
                </span>
              </button>
              {faucetError && (
                <p className="px-3 py-1 text-[11px] text-tend-warn leading-snug">
                  {faucetError}
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(addr);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-[13px] text-tend-text hover:bg-tend-panel transition cursor-pointer"
              >
                <span>{copied ? "Copied!" : "Copy address"}</span>
              </button>
              <button
                type="button"
                disabled={isDisconnecting}
                onClick={() => {
                  disconnect();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-[13px] text-tend-warn hover:bg-tend-panel transition cursor-pointer"
              >
                <span>{isDisconnecting ? "Disconnecting…" : "Disconnect"}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        disabled={isConnecting}
        onClick={() => {
          if (wallets.length === 1) {
            connect(wallets[0]);
          } else {
            setMenuOpen((o) => !o);
          }
        }}
        className="inline-flex h-10 items-center justify-center rounded-full bg-tend-nav-text px-4 font-ui text-[13px] font-semibold text-tend-ink hover:brightness-95 transition cursor-pointer disabled:opacity-60"
      >
        {isConnecting ? "Connecting…" : "Connect wallet"}
      </button>

      {menuOpen && (
        <div className="absolute right-0 mt-2 w-60 rounded-[14px] bg-tend-card border border-tend-border p-2 shadow-2xl z-50">
          <p className="px-3 py-1.5 text-[11px] font-ui text-tend-muted">
            Select a Solana Devnet wallet
          </p>
          {wallets.length === 0 ? (
            <p className="px-3 py-2.5 text-[13px] text-tend-muted leading-snug">
              No Wallet Standard wallet detected. Install Phantom, Backpack, or
              Solflare and refresh.
            </p>
          ) : (
            <div className="flex flex-col gap-1 mt-1">
              {wallets.map((w) => (
                <button
                  key={w.name}
                  type="button"
                  onClick={() => {
                    connect(w);
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-[13px] font-medium text-tend-text hover:bg-tend-panel transition cursor-pointer"
                >
                  {w.icon && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={w.icon}
                      alt=""
                      className="h-5 w-5 rounded-[4px]"
                    />
                  )}
                  <span>{w.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function NavLinksList({ pathname }: { pathname: string | null }) {
  return (
    <nav aria-label="Primary" className="hidden md:flex items-center gap-2">
      {NAV_LINKS.map((item) => {
        const isActive =
          pathname !== null &&
          (item.href === "/"
            ? pathname === "/" || pathname.startsWith("/vault")
            : pathname.startsWith(item.href) ||
              (item.href === "/portfolio" && pathname.startsWith("/rebalance")));

        return (
          <Link
            key={item.href}
            href={item.href}
            className={`inline-flex h-10 items-center justify-center rounded-full px-4 font-ui text-[15px] font-medium leading-none transition ${
              isActive
                ? "bg-tend-accent text-tend-ink font-semibold"
                : "text-tend-nav-text hover:text-tend-text hover:bg-tend-chip/50"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function NavLinks() {
  const pathname = usePathname();
  return <NavLinksList pathname={pathname} />;
}

/**
 * Global top navigation bar mirroring Figma `Tend/Navbar` (50:599).
 */
export function Navbar() {
  const client = useClient<AppClient>();

  return (
    <header
      className="sticky top-0 z-40 w-full backdrop-blur-md"
      style={{
        background:
          "linear-gradient(180deg, rgba(83, 49, 74, 0.30) 0%, rgba(19, 21, 25, 0.88) 100%)",
      }}
    >
      <div className="mx-auto flex h-[84px] max-w-[1622px] items-center justify-between px-6">
        {/* Left: Tend clover mark + wordmark */}
        <Link
          href="/"
          className="inline-flex items-center gap-2.5 hover:opacity-90 transition"
        >
          <TendMark size={35} />
          <span className="text-[30px] font-semibold tracking-tight text-tend-text leading-none">
            tend
          </span>
        </Link>

        {/* Center: Primary navigation (wrapped in Suspense for Next.js 16 dynamic routes) */}
        <Suspense fallback={<NavLinksList pathname={null} />}>
          <NavLinks />
        </Suspense>

        {/* Right: Devnet badge + Wallet Standard button */}
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-10 items-center justify-center rounded-full bg-tend-chip border border-tend-border px-4 font-ui text-[13px] font-medium text-tend-muted">
            Devnet
          </span>
          <WalletReadyGate
            client={client}
            fallback={
              <span className="inline-flex h-10 w-[127px] items-center justify-center rounded-full bg-tend-chip border border-tend-border font-ui text-[13px] text-tend-muted">
                …
              </span>
            }
          >
            <WalletButton />
          </WalletReadyGate>
        </div>
      </div>
    </header>
  );
}
