"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { Address } from "@solana/kit";
import { useClient } from "@solana/react";
import { useConnectedWallet } from "@solana/kit-plugin-wallet/react";
import { TendCard, TendPanel } from "@/components/ui/TendCard";
import { PillButton } from "@/components/ui/PillButton";
import { Chip } from "@/components/ui/Chip";
import {
  AllocationBar,
  TEND_ASSET_COLORS,
  TEND_ASSET_HEX,
} from "@/components/ui/AllocationBar";
import { KeyValueRow } from "@/components/ui/KeyValueRow";
import { ModalHeader } from "@/components/ui/ModalHeader";
import { TxBanner } from "@/components/ui/TxBanner";
import type { AppClient } from "@/lib/solana/client";
import {
  useApprovedAssets,
  useConfig,
  useVaults,
  type LiveApprovedAsset,
} from "@/hooks/useTendData";
import {
  useCreateVault,
  type CreateVaultResult,
} from "@/hooks/useTendActions";
import { formatDurationShort } from "@/lib/solana/math";
import { shortenAddress, type TokenCategory } from "@/lib/metadata/devnet";

const CATEGORIES: readonly ("All" | TokenCategory)[] = [
  "All",
  "Crypto",
  "Stocks",
  "ETFs",
  "Commodities",
  "Treasuries",
];

const DEFAULT_PREFERRED_SYMBOLS = [
  "tendSOL",
  "tendNVDA",
  "tendGOLD",
  "tendTBILL",
];

function formatPriceUsd(price: number): string {
  if (price >= 100) {
    return `$${price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `$${price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

export default function CreateVaultPage() {
  const client = useClient<AppClient>();
  const connected = useConnectedWallet(client);
  const { data: config } = useConfig();
  const { data: existingVaults } = useVaults();
  const {
    data: approvedAssets,
    isLoading: assetsLoading,
    isError: assetsError,
    refetch: refetchAssets,
  } = useApprovedAssets(true);
  const createVault = useCreateVault();

  const [vaultName, setVaultName] = useState("All-Weather RWA 4");
  const [vaultThesis, setVaultThesis] = useState("");
  const [remixedFrom, setRemixedFrom] = useState<{
    address: string;
    name: string;
  } | null>(null);
  const [selectedMints, setSelectedMints] = useState<Address[]>([]);
  const [hasInitializedSelection, setHasInitializedSelection] = useState(false);
  const [weights, setWeights] = useState<number[]>([40, 30, 20, 10]);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("All");
  const [launched, setLaunched] = useState<CreateVaultResult | null>(null);

  // Seed default 4-asset mix (or prefill from `?remix=<vaultAddress>`) once live data loads
  useEffect(() => {
    if (
      hasInitializedSelection ||
      !approvedAssets ||
      approvedAssets.length < 4
    ) {
      return;
    }

    const remixAddr =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("remix")
        : null;

    if (remixAddr) {
      if (!existingVaults) return;
      const parent = existingVaults.find((v) => v.address === remixAddr);
      if (parent) {
        const activeMints = new Set(approvedAssets.map((a) => a.mint));
        const parentMints = parent.assets
          .map((a) => a.mint)
          .filter((m) => activeMints.has(m));
        if (parentMints.length === 4) {
          setSelectedMints(parentMints);
          setWeights(parent.assets.map((a) => Math.round(a.weightBps / 100)));
          setVaultName(`${parent.name} Remix`.slice(0, 32));
          setRemixedFrom({ address: parent.address, name: parent.name });
          setHasInitializedSelection(true);
          return;
        }
      }
    }

    const preferred = DEFAULT_PREFERRED_SYMBOLS.map((sym) =>
      approvedAssets.find((a) => a.symbol === sym),
    ).filter((a): a is LiveApprovedAsset => Boolean(a));

    const initial =
      preferred.length === 4 ? preferred : approvedAssets.slice(0, 4);
    setSelectedMints(initial.map((a) => a.mint));
    setHasInitializedSelection(true);
  }, [approvedAssets, existingVaults, hasInitializedSelection]);

  const assetByMint = useMemo(() => {
    const map = new Map<Address, LiveApprovedAsset>();
    for (const a of approvedAssets ?? []) {
      map.set(a.mint, a);
    }
    return map;
  }, [approvedAssets]);

  const selectedTokens = useMemo(
    () =>
      selectedMints
        .map((m) => assetByMint.get(m))
        .filter((x): x is LiveApprovedAsset => Boolean(x)),
    [selectedMints, assetByMint],
  );

  const filteredTokens = useMemo(() => {
    const list = approvedAssets ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((tk) => {
      const matchesCat = category === "All" || tk.category === category;
      const matchesQuery =
        !q ||
        tk.symbol.toLowerCase().includes(q) ||
        tk.name.toLowerCase().includes(q) ||
        tk.mint.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [approvedAssets, category, searchQuery]);

  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const formValid =
    vaultName.trim().length > 0 &&
    selectedTokens.length === 4 &&
    totalWeight === 100 &&
    weights.every((w) => w > 0);
  const canLaunch =
    Boolean(connected) && formValid && !createVault.isPending;

  const cooldownSec = Number(config?.cooldown ?? 60n);
  const cooldownLabel = formatDurationShort(cooldownSec) || `${cooldownSec}s`;
  const perfFeeBps = config?.performanceFeeBps ?? 1000;
  const treasuryShareBps = config?.treasuryPerfShareBps ?? 2000;
  const creatorCutPct = (10_000 - treasuryShareBps) / 100;
  const creatorEffectivePct =
    ((perfFeeBps / 100) * (10_000 - treasuryShareBps)) / 10_000;

  function toggleToken(mint: Address) {
    if (createVault.error) createVault.reset();
    setSelectedMints((prev) => {
      if (prev.includes(mint)) {
        return prev.filter((m) => m !== mint);
      }
      if (prev.length >= 4) return prev;
      return [...prev, mint];
    });
  }

  function updateWeight(idx: number, next: number) {
    if (createVault.error) createVault.reset();
    const clamped = Math.max(0, Math.min(100, Math.round(next)));
    setWeights((prev) => prev.map((w, i) => (i === idx ? clamped : w)));
  }

  async function handleLaunch() {
    if (!canLaunch || selectedTokens.length !== 4) return;
    const assetMints: [Address, Address, Address, Address] = [
      selectedTokens[0].mint,
      selectedTokens[1].mint,
      selectedTokens[2].mint,
      selectedTokens[3].mint,
    ];
    const weightsBps: [number, number, number, number] = [
      weights[0] * 100,
      weights[1] * 100,
      weights[2] * 100,
      weights[3] * 100,
    ];
    try {
      const res = await createVault.mutateAsync({
        name: vaultName.trim(),
        thesis: vaultThesis.trim() || undefined,
        remixedFrom: remixedFrom ?? undefined,
        assetMints,
        weightsBps,
        config,
        existingVaults,
      });
      setLaunched(res);
    } catch {
      // Error surfaced cleanly via TxBanner
    }
  }

  const ctaLabel = !connected
    ? "Connect wallet to launch vault"
    : createVault.isPending
      ? "Deploying vault on Devnet…"
      : "Launch Creator 4 vault";

  return (
    <div className="w-full max-w-[1440px] mx-auto px-6 lg:px-10 pt-3 pb-16">
      {/* Breadcrumb bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-[13px] text-tend-muted">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 font-medium text-tend-muted hover:text-tend-text transition"
        >
          <span aria-hidden="true">‹</span> Back to Discover
        </Link>
        <span>
          Creator 4 ·{" "}
          {approvedAssets
            ? `${approvedAssets.length} live Devnet allowlisted tokens`
            : "Loading allowlist…"}{" "}
          · Weights total 100%
        </span>
      </div>

      {/* Main 2-column grid (mirrors Figma Create Vault 33:307) */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_520px] gap-5 items-start">
        {/* LEFT COLUMN: 3-step Creator 4 builder */}
        <TendCard className="p-6 flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-[28px] font-semibold text-tend-text leading-tight">
                Create a Creator 4 vault
              </h1>
              <p className="mt-1 text-[13px] text-tend-muted">
                Pick 4 admin-approved Crypto or RWA assets and set their target
                weights. Anyone can invest with Test USDC.
              </p>
            </div>
            <Chip tone="dot">{selectedTokens.length} / 4 assets selected</Chip>
          </div>

          <hr className="border-tend-border/55" />

          {/* Step 1: Vault name & thesis */}
          <div className="flex flex-col gap-3">
            {remixedFrom && (
              <div className="flex items-center justify-between gap-2 rounded-[12px] bg-tend-panel border border-tend-accent/40 px-3.5 py-2 text-[13px]">
                <span className="text-tend-text">
                  <span className="text-tend-accent font-semibold">↳ Remixing</span>{" "}
                  <strong className="font-semibold">{remixedFrom.name}</strong> — swap
                  any assets or weights below.
                </span>
                <button
                  type="button"
                  onClick={() => setRemixedFrom(null)}
                  className="text-[12px] text-tend-muted hover:text-tend-text cursor-pointer"
                >
                  Clear
                </button>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-[13px]">
                <span className="text-[16px] font-semibold text-tend-text">
                  1. Vault name &amp; thesis
                </span>
                <span className="text-tend-muted">
                  Shown on Discover &amp; Vault Detail
                </span>
              </div>
              <TendPanel className="flex items-center justify-between px-4 py-3">
                <input
                  type="text"
                  maxLength={32}
                  disabled={createVault.isPending}
                  value={vaultName}
                  onChange={(e) => setVaultName(e.target.value)}
                  placeholder="e.g. All-Weather RWA 4"
                  className="w-full bg-transparent text-[16px] font-semibold text-tend-text outline-none placeholder:text-tend-muted disabled:opacity-60"
                />
                <span className="shrink-0 text-[13px] text-tend-muted tabular-nums">
                  {vaultName.length} / 32
                </span>
              </TendPanel>
              <TendPanel className="flex flex-col gap-1 px-4 py-2.5">
                <textarea
                  rows={2}
                  maxLength={240}
                  disabled={createVault.isPending}
                  value={vaultThesis}
                  onChange={(e) => setVaultThesis(e.target.value)}
                  placeholder="Optional vault thesis — why do these 4 assets belong together?"
                  className="w-full resize-none bg-transparent text-[13px] text-tend-text outline-none placeholder:text-tend-muted disabled:opacity-60 leading-relaxed"
                />
                <span className="self-end text-[11px] text-tend-axis tabular-nums">
                  {vaultThesis.length} / 240
                </span>
              </TendPanel>
            </div>
          </div>

          {/* Step 2: Scalable Search Bar + 4 Selected Slots */}
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <span className="text-[16px] font-semibold text-tend-text">
                2. Choose 4 approved assets
              </span>
              <span className="text-tend-muted">
                Crypto, Stocks, ETFs, Commodities &amp; Treasuries
              </span>
            </div>

            {assetsError ? (
              <TendPanel className="p-4 flex items-center justify-between gap-3 border-tend-warn/40">
                <span className="text-[13px] text-tend-warn">
                  Could not load approved assets from Devnet.
                </span>
                <PillButton
                  variant="secondary"
                  size="sm"
                  onClick={() => refetchAssets()}
                >
                  Retry
                </PillButton>
              </TendPanel>
            ) : (
              <button
                type="button"
                disabled={assetsLoading || createVault.isPending}
                onClick={() => setPickerOpen(true)}
                className="flex w-full items-center justify-between gap-3 rounded-[12px] bg-tend-panel border border-tend-border px-3.5 py-2.5 text-left hover:border-tend-accent/70 transition cursor-pointer disabled:opacity-60"
              >
                <span className="inline-flex items-center gap-2.5 text-[13px] text-tend-muted">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                  >
                    <circle
                      cx="7.25"
                      cy="7.25"
                      r="4.75"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                    <path
                      d="M10.75 10.75L14 14"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  </svg>
                  Search approved Crypto &amp; RWA tokens by name, ticker, or
                  mint…
                </span>
                <Chip tone="active">
                  {assetsLoading
                    ? "Loading…"
                    : `Browse all ${approvedAssets?.length ?? 0}`}
                </Chip>
              </button>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[0, 1, 2, 3].map((slotIdx) => {
                const token = selectedTokens[slotIdx];
                if (!token) {
                  return (
                    <button
                      key={`empty-${slotIdx}`}
                      type="button"
                      disabled={assetsLoading || createVault.isPending}
                      onClick={() => setPickerOpen(true)}
                      className="flex h-[58px] items-center justify-center rounded-[12px] bg-tend-bg border border-dashed border-tend-border text-[12px] font-medium text-tend-muted hover:border-tend-accent hover:text-tend-text transition cursor-pointer disabled:opacity-50"
                    >
                      {assetsLoading ? "Loading…" : `+ Asset #${slotIdx + 1}`}
                    </button>
                  );
                }

                return (
                  <div
                    key={token.mint}
                    className="flex items-center justify-between gap-2 rounded-[12px] bg-tend-panel border border-tend-accent px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${TEND_ASSET_COLORS[slotIdx]}`}
                      />
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 text-[14px] font-semibold text-tend-text leading-tight">
                          <span className="truncate">{token.symbol}</span>
                          <span className="text-[11px] font-medium text-tend-accent shrink-0">
                            #{slotIdx + 1}
                          </span>
                        </p>
                        <p className="text-[11px] text-tend-muted truncate tabular-nums">
                          {formatPriceUsd(token.priceUsdc)} · {token.category}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={createVault.isPending}
                      onClick={() => toggleToken(token.mint)}
                      aria-label={`Remove ${token.symbol}`}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-tend-chip text-tend-muted hover:text-tend-text cursor-pointer disabled:opacity-40"
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Step 3: Set target weights */}
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="text-[16px] font-semibold text-tend-text">
                  3. Set target weights
                </span>
                <Chip tone={totalWeight === 100 ? "accent" : "warning"}>
                  Total: {totalWeight}% {totalWeight === 100 ? "✓" : ""}
                </Chip>
              </div>
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { label: "Equal 25%", vals: [25, 25, 25, 25] },
                    { label: "40 / 30 / 20 / 10", vals: [40, 30, 20, 10] },
                    { label: "50 / 20 / 20 / 10", vals: [50, 20, 20, 10] },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={createVault.isPending}
                    onClick={() => setWeights([...preset.vals])}
                    className="rounded-full bg-tend-chip border border-tend-border px-2.5 py-1 text-[12px] font-medium text-tend-muted hover:text-tend-text hover:bg-tend-chip-active transition cursor-pointer disabled:opacity-50"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              {[0, 1, 2, 3].map((idx) => {
                const token = selectedTokens[idx];
                const pct = weights[idx] ?? 0;
                return (
                  <TendPanel
                    key={idx}
                    className="flex items-center gap-4 px-4 py-3"
                  >
                    <div className="flex w-[165px] shrink-0 items-center gap-2.5 min-w-0">
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${TEND_ASSET_COLORS[idx]}`}
                      />
                      <span className="text-[14px] font-semibold text-tend-text truncate">
                        {token?.symbol ?? `Slot #${idx + 1}`}
                      </span>
                      <span className="text-[12px] text-tend-muted truncate">
                        {token?.category ?? "Unassigned"}
                      </span>
                    </div>

                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      disabled={createVault.isPending}
                      value={pct}
                      onChange={(e) => updateWeight(idx, Number(e.target.value))}
                      className="flex-1 h-1.5 cursor-pointer rounded-full accent-[#A6F26B] disabled:opacity-50"
                      style={{ accentColor: TEND_ASSET_HEX[idx] }}
                    />

                    <div className="flex w-[82px] shrink-0 items-center justify-between rounded-[8px] bg-tend-bg border border-tend-border px-2.5 py-1.5">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={createVault.isPending}
                        value={pct}
                        onChange={(e) =>
                          updateWeight(idx, Number(e.target.value))
                        }
                        className="w-10 bg-transparent text-[15px] font-semibold text-tend-text outline-none tabular-nums disabled:opacity-60"
                      />
                      <span className="text-[12px] text-tend-muted">%</span>
                    </div>
                  </TendPanel>
                );
              })}
            </div>
          </div>
        </TendCard>

        {/* RIGHT COLUMN: Live Discover Preview + Creator Launch Ticket */}
        <div className="flex flex-col gap-4">
          <TendCard className="p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between text-[13px]">
              <h2 className="text-[16px] font-semibold text-tend-text">
                Live preview
              </h2>
              <span className="text-tend-muted">
                How it appears on Discover
              </span>
            </div>

            <TendPanel className="p-4 flex flex-col gap-4 rounded-[14px]">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[20px] font-semibold text-tend-text leading-tight">
                    {vaultName.trim() || "Untitled Vault"}
                  </p>
                  <p className="mt-1 text-[13px] text-tend-muted">
                    Created by{" "}
                    <span className="font-medium text-tend-creator">
                      {connected
                        ? shortenAddress(connected.account.address)
                        : "Your wallet"}
                    </span>
                  </p>
                </div>
                <Chip tone="active">Creator 4</Chip>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <p className="text-[12px] text-tend-muted">
                    Initial share price
                  </p>
                  <p className="mt-0.5 text-[15px] font-semibold text-tend-text tabular-nums">
                    1.000 USDC
                  </p>
                </div>
                <div>
                  <p className="text-[12px] text-tend-muted">Starting TVL</p>
                  <p className="mt-0.5 text-[15px] font-semibold text-tend-muted tabular-nums">
                    $0 USDC
                  </p>
                </div>
                <div>
                  <p className="text-[12px] text-tend-muted">Cooldown</p>
                  <p className="mt-0.5 text-[15px] font-semibold text-tend-text">
                    {cooldownLabel}
                  </p>
                </div>
              </div>

              <AllocationBar weights={weights} size="sm" />

              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                {[0, 1, 2, 3].map((idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1.5"
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[idx]}`}
                    />
                    <span className="font-medium text-tend-text">
                      {selectedTokens[idx]?.symbol ?? `#${idx + 1}`}
                    </span>
                    <span className="text-tend-muted tabular-nums">
                      {weights[idx]}%
                    </span>
                  </span>
                ))}
              </div>
            </TendPanel>
          </TendCard>

          <TendCard className="p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-semibold text-tend-text">
                Creator earnings &amp; deploy
              </h2>
              <Chip tone="accent">Thursday Payday</Chip>
            </div>
            <hr className="border-tend-border/55" />

            <div className="flex flex-col gap-2.5">
              <KeyValueRow
                label="Creator profit share"
                value={`${creatorEffectivePct.toFixed(0)}% of investor profit (${creatorCutPct.toFixed(0)}% cut)`}
                tone="accent"
              />
              <KeyValueRow
                label="Fee payouts"
                value="Thursdays 00:00 UTC + on redeems"
              />
              <KeyValueRow
                label="Share token"
                value="Token-2022 Non-Transferable"
              />
              <KeyValueRow
                label="Rebalance cooldown"
                value={`${cooldownLabel} (starts at creation)`}
              />
              <KeyValueRow
                label="Est. network rent"
                value="~0.018 Devnet SOL (vault, mint & 6 ATAs)"
                tone="muted"
              />
            </div>

            <TendPanel className="px-3.5 py-2.5 flex items-center gap-2 text-[13px]">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  formValid ? "bg-tend-accent" : "bg-tend-warn"
                }`}
              />
              <span className="text-tend-text">
                {formValid
                  ? "Ready: 4 distinct approved assets · Weights total 100%"
                  : "Pick 4 approved assets with non-zero weights totaling 100%"}
              </span>
            </TendPanel>

            <div className="flex flex-col items-center gap-2.5">
              <PillButton
                variant="primary"
                size="md"
                fullWidth
                className="h-[46px]"
                disabled={!canLaunch}
                onClick={handleLaunch}
              >
                {ctaLabel}
              </PillButton>
              <TxBanner
                isPending={createVault.isPending}
                signature={createVault.data?.signature}
                error={createVault.error}
                pendingLabel="Approve vault creation in wallet & confirming on Devnet…"
                successLabel={`Created ${createVault.data?.name ?? "vault"} on Devnet`}
                onDismiss={() => createVault.reset()}
              />
              <p className="text-[12px] text-tend-muted">
                Publishes immediately to Discover on Solana Devnet
              </p>
            </div>
          </TendCard>
        </div>
      </div>

      {/* Token Picker Modal (live 14 Crypto + RWA tokens) */}
      {pickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-tend-ink/80 backdrop-blur-sm p-4"
          onClick={() => setPickerOpen(false)}
        >
          <TendCard
            className="w-full max-w-[640px] p-6 border-tend-border flex flex-col gap-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <ModalHeader
              title="Select approved assets"
              subtitle={`Pick 4 distinct tokens from the Tend Devnet allowlist (${selectedTokens.length} / 4 selected)`}
              onClose={() => setPickerOpen(false)}
            />

            {/* Pinned 4 slots */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[0, 1, 2, 3].map((i) => {
                const tk = selectedTokens[i];
                if (!tk) {
                  return (
                    <div
                      key={i}
                      className="flex h-9 items-center justify-center rounded-[10px] bg-tend-bg border border-dashed border-tend-border text-[12px] text-tend-muted"
                    >
                      + Asset #{i + 1}
                    </div>
                  );
                }
                return (
                  <button
                    key={tk.mint}
                    type="button"
                    onClick={() => toggleToken(tk.mint)}
                    className="flex h-9 items-center justify-between rounded-[10px] bg-tend-panel border border-tend-border px-2.5 text-[12px] text-tend-text cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium truncate">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${TEND_ASSET_COLORS[i]}`}
                      />
                      <span className="truncate">{tk.symbol}</span>
                    </span>
                    <span className="text-tend-muted ml-1">×</span>
                  </button>
                );
              })}
            </div>

            {/* Active search input */}
            <TendPanel className="flex items-center gap-2.5 px-3.5 py-2.5 border-tend-accent">
              <span className="text-tend-accent text-[14px]">⌕</span>
              <input
                autoFocus
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name, ticker, or mint address…"
                className="w-full bg-transparent text-[13px] text-tend-text outline-none placeholder:text-tend-muted"
              />
              <span className="shrink-0 font-ui text-[11px] text-tend-axis">
                {filteredTokens.length} assets
              </span>
            </TendPanel>

            {/* Category filter chips */}
            <div className="flex flex-wrap items-center gap-1.5">
              {CATEGORIES.map((cat) => {
                const active = cat === category;
                const count =
                  cat === "All"
                    ? (approvedAssets?.length ?? 0)
                    : (approvedAssets ?? []).filter((a) => a.category === cat)
                        .length;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`rounded-full px-3 py-1 text-[12px] font-medium border transition cursor-pointer ${
                      active
                        ? "bg-tend-accent border-tend-accent text-tend-ink font-semibold"
                        : "bg-tend-chip border-tend-border text-tend-muted hover:text-tend-text"
                    }`}
                  >
                    {cat} ({count})
                  </button>
                );
              })}
            </div>

            {/* Scrollable allowlist rows */}
            <TendPanel className="max-h-[320px] overflow-y-auto divide-y divide-tend-border/40 p-1.5">
              {filteredTokens.length === 0 ? (
                <p className="px-3 py-6 text-center text-[13px] text-tend-muted">
                  No approved tokens match &ldquo;{searchQuery}&rdquo;.
                </p>
              ) : (
                filteredTokens.map((tk) => {
                  const idx = selectedMints.indexOf(tk.mint);
                  const isSelected = idx !== -1;
                  return (
                    <div
                      key={tk.mint}
                      className="flex items-center justify-between gap-3 rounded-[8px] px-3 py-2.5 hover:bg-tend-chip-active/50 transition"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                            isSelected
                              ? TEND_ASSET_COLORS[idx]
                              : "bg-tend-chip border border-tend-border"
                          }`}
                        />
                        <div className="min-w-0">
                          <p className="text-[15px] font-semibold text-tend-text leading-tight">
                            {tk.symbol}{" "}
                            <span className="text-[13px] font-normal text-tend-muted">
                              {tk.name}
                            </span>
                          </p>
                          <p className="font-ui text-[11px] text-tend-axis">
                            {tk.category} · {shortenAddress(tk.mint)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-[13px] font-medium text-tend-text tabular-nums">
                          {formatPriceUsd(tk.priceUsdc)}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleToken(tk.mint)}
                          disabled={!isSelected && selectedMints.length >= 4}
                          className={`rounded-full px-3 py-1 text-[12px] font-medium border transition cursor-pointer disabled:opacity-40 ${
                            isSelected
                              ? "bg-tend-chip-active border-tend-border text-tend-accent"
                              : "bg-tend-chip border-tend-border text-tend-text hover:bg-tend-accent hover:text-tend-ink hover:border-tend-accent"
                          }`}
                        >
                          {isSelected ? `#${idx + 1} Selected ✓` : "+ Add"}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </TendPanel>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[12px] text-tend-muted">
                {selectedTokens.length < 4
                  ? `Select ${4 - selectedTokens.length} more asset(s)`
                  : "4 / 4 assets ready"}
              </span>
              <div className="flex items-center gap-2">
                <PillButton
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedMints([])}
                >
                  Clear
                </PillButton>
                <PillButton
                  variant="primary"
                  size="sm"
                  onClick={() => setPickerOpen(false)}
                >
                  Done ({selectedTokens.length}/4)
                </PillButton>
              </div>
            </div>
          </TendCard>
        </div>
      )}

      {/* Live Launched Receipt Modal */}
      {launched && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-tend-ink/80 backdrop-blur-sm p-4"
          onClick={() => setLaunched(null)}
        >
          <TendCard
            className="w-full max-w-[540px] p-7 border-tend-border flex flex-col items-center gap-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-13 w-13 items-center justify-center rounded-full bg-tend-accent text-tend-ink text-[22px] font-bold">
              ✓
            </div>
            <div className="text-center">
              <h2 className="text-[26px] font-semibold text-tend-text">
                {launched.name} is live!
              </h2>
              <p className="mt-1 text-[13px] text-tend-muted">
                Your Creator 4 vault (Vault #{launched.vaultId.toString()}) is
                deployed on Solana Devnet and listed on Discover.
              </p>
            </div>

            <TendPanel className="w-full p-4 flex flex-col gap-3">
              <AllocationBar weights={weights} size="sm" />
              <div className="flex flex-col gap-2 pt-1">
                <KeyValueRow
                  label="Vault address"
                  value={
                    <a
                      href={`https://explorer.solana.com/address/${launched.vaultAddress}?cluster=devnet`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-2"
                    >
                      {shortenAddress(launched.vaultAddress)} ↗
                    </a>
                  }
                  tone="link"
                />
                <KeyValueRow
                  label="Share mint"
                  value={
                    <a
                      href={`https://explorer.solana.com/address/${launched.shareMint}?cluster=devnet`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-2"
                    >
                      {shortenAddress(launched.shareMint)} (Token-2022) ↗
                    </a>
                  }
                  tone="link"
                />
                <KeyValueRow
                  label="Transaction"
                  value={
                    <a
                      href={`https://explorer.solana.com/tx/${launched.signature}?cluster=devnet`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-2"
                    >
                      View on Solana Explorer ↗
                    </a>
                  }
                  tone="link"
                />
                <KeyValueRow
                  label="Next rebalance"
                  value={`Available in ${cooldownLabel}`}
                  tone="muted"
                />
              </div>
            </TendPanel>

            <div className="flex w-full flex-col gap-2.5">
              <Link href={`/vault/${launched.vaultAddress}`} className="w-full">
                <PillButton variant="primary" size="md" fullWidth>
                  Open {launched.name} &amp; make first deposit
                </PillButton>
              </Link>
              <Link href="/" className="w-full">
                <PillButton variant="secondary" size="md" fullWidth>
                  Back to Discover
                </PillButton>
              </Link>
            </div>
          </TendCard>
        </div>
      )}
    </div>
  );
}
