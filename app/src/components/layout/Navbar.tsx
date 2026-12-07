"use client";

import { Suspense, useState, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useClient } from "@solana/react";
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
  const wallets = useWallets(client);
  const connected = useConnectedWallet(client);
  const { dispatch: connect, isRunning: isConnecting } = useConnect(client);
  const { dispatch: disconnect, isRunning: isDisconnecting } =
    useDisconnect(client);

  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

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
              onClick={() => {
                navigator.clipboard?.writeText(addr);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              className="mt-1 flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-[13px] text-tend-text hover:bg-tend-panel transition cursor-pointer"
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

function NavbarFrame({ pathname }: { pathname: string | null }) {
  const client = useClient<AppClient>();
  const hasPurpleHero = pathname === "/" || pathname === "/portfolio";

  return (
    <header
      className="sticky top-0 z-40 w-full backdrop-blur-md"
      style={{
        background: hasPurpleHero
          ? "#211B24"
          : "linear-gradient(180deg, rgba(83, 49, 74, 0.30) 0%, rgba(19, 21, 25, 0.88) 100%)",
      }}
    >
      <div className="flex md:grid md:grid-cols-[1fr_auto_1fr] h-[84px] w-full items-center justify-between px-6 lg:px-10">
        {/* Left: Tend clover mark + wordmark */}
        <Link
          href="/"
          className="inline-flex items-center gap-2.5 justify-self-start hover:opacity-90 transition"
        >
          <TendMark size={35} />
          <span className="text-[30px] font-semibold tracking-tight text-tend-text leading-none">
            tend
          </span>
        </Link>

        {/* Center: Primary navigation */}
        <div className="hidden md:flex justify-self-center">
          <NavLinksList pathname={pathname} />
        </div>

        {/* Right: Devnet badge + Wallet Standard button */}
        <div className="flex items-center gap-2.5 justify-self-end">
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

function NavbarWithPathname() {
  const pathname = usePathname();
  return <NavbarFrame pathname={pathname} />;
}

/**
 * Global top navigation bar mirroring Figma `Tend/Navbar` (50:599).
 * Shifts cleanly left of the full-height docked right sidebar on Vault Detail.
 */
export function Navbar() {
  return (
    <Suspense fallback={<NavbarFrame pathname={null} />}>
      <NavbarWithPathname />
    </Suspense>
  );
}
