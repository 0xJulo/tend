"use client";

import { useState } from "react";
import Link from "next/link";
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

interface TokenOption {
  ticker: string;
  name: string;
  mintShort: string;
  price: string;
  category: "Majors" | "DeFi" | "LSTs" | "Memes" | "Infra";
}

const ALLOWLIST_TOKENS: readonly TokenOption[] = [
  { ticker: "tSOL", name: "Solana", mintShort: "3AsL...PH11", price: "$150.00", category: "Majors" },
  { ticker: "tJUP", name: "Jupiter", mintShort: "AeJm...XNGu", price: "$1.00", category: "DeFi" },
  { ticker: "tWIF", name: "dogwifhat", mintShort: "8VoS...Quth", price: "$2.50", category: "Memes" },
  { ticker: "tPYTH", name: "Pyth Network", mintShort: "9ZZA...p1um", price: "$0.40", category: "Infra" },
  { ticker: "JTO", name: "Jito", mintShort: "jtoj...7k9m", price: "$3.45", category: "LSTs" },
  { ticker: "RAY", name: "Raydium", mintShort: "4k3D...X6R", price: "$4.85", category: "DeFi" },
  { ticker: "ORCA", name: "Orca", mintShort: "orca...9m2B", price: "$3.90", category: "DeFi" },
  { ticker: "BONK", name: "Bonk", mintShort: "DezX...B263", price: "$0.000032", category: "Memes" },
];

const CATEGORIES = ["All", "Majors", "DeFi", "LSTs", "Memes", "Infra"] as const;

export default function CreateVaultPage() {
  const [vaultName, setVaultName] = useState("Solana DeFi Core");
  const [selectedTickers, setSelectedTickers] = useState<string[]>([
    "tSOL",
    "tJUP",
    "tWIF",
    "tPYTH",
  ]);
  const [weights, setWeights] = useState<number[]>([40, 30, 20, 10]);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("All");
  const [launchedOpen, setLaunchedOpen] = useState(false);

  const selectedTokens = selectedTickers
    .map((t) => ALLOWLIST_TOKENS.find((x) => x.ticker === t))
    .filter((x): x is TokenOption => Boolean(x));

  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const isValid =
    vaultName.trim().length > 0 &&
    selectedTokens.length === 4 &&
    totalWeight === 100 &&
    weights.every((w) => w > 0);

  const filteredTokens = ALLOWLIST_TOKENS.filter((tk) => {
    const matchesCat = category === "All" || tk.category === category;
    const q = searchQuery.trim().toLowerCase();
    const matchesQuery =
      !q ||
      tk.ticker.toLowerCase().includes(q) ||
      tk.name.toLowerCase().includes(q) ||
      tk.mintShort.toLowerCase().includes(q);
    return matchesCat && matchesQuery;
  });

  function toggleToken(ticker: string) {
    setSelectedTickers((prev) => {
      if (prev.includes(ticker)) {
        return prev.filter((t) => t !== ticker);
      }
      if (prev.length >= 4) return prev;
      return [...prev, ticker];
    });
  }

  function updateWeight(idx: number, next: number) {
    const clamped = Math.max(0, Math.min(100, Math.round(next)));
    setWeights((prev) => prev.map((w, i) => (i === idx ? clamped : w)));
  }

  return (
    <div className="mx-auto max-w-[1622px] px-6 pt-3 pb-16">
      {/* Breadcrumb bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-[13px] text-tend-muted">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 font-medium text-tend-muted hover:text-tend-text transition"
        >
          <span aria-hidden="true">‹</span> Back to Discover
        </Link>
        <span>
          Creator 4 · {ALLOWLIST_TOKENS.length} allowlisted tokens · Weights
          total 100%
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
                Pick 4 admin-approved assets and set their target weights.
                Anyone can invest with USDC.
              </p>
            </div>
            <Chip tone="dot">{selectedTokens.length} / 4 assets selected</Chip>
          </div>

          <hr className="border-tend-border/55" />

          {/* Step 1: Vault name */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-[16px] font-semibold text-tend-text">
                1. Vault name
              </span>
              <span className="text-tend-muted">
                Public display name on Discover
              </span>
            </div>
            <TendPanel className="flex items-center justify-between px-4 py-3">
              <input
                type="text"
                maxLength={32}
                value={vaultName}
                onChange={(e) => setVaultName(e.target.value)}
                placeholder="e.g. Solana DeFi Core"
                className="w-full bg-transparent text-[16px] font-semibold text-tend-text outline-none placeholder:text-tend-muted"
              />
              <span className="shrink-0 text-[13px] text-tend-muted tabular-nums">
                {vaultName.length} / 32
              </span>
            </TendPanel>
          </div>

          {/* Step 2: Scalable Search Bar + 4 Selected Slots */}
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <span className="text-[16px] font-semibold text-tend-text">
                2. Choose 4 approved assets
              </span>
              <span className="text-tend-muted">
                Allowlisted tokens · No duplicates · Excludes USDC
              </span>
            </div>

            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="flex w-full items-center justify-between gap-3 rounded-[12px] bg-tend-panel border border-tend-border px-3.5 py-2.5 text-left hover:border-tend-accent/70 transition cursor-pointer"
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
                Search approved tokens by name, ticker, or mint…
              </span>
              <Chip tone="active">Browse all {ALLOWLIST_TOKENS.length}</Chip>
            </button>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[0, 1, 2, 3].map((slotIdx) => {
                const token = selectedTokens[slotIdx];
                if (!token) {
                  return (
                    <button
                      key={`empty-${slotIdx}`}
                      type="button"
                      onClick={() => setPickerOpen(true)}
                      className="flex h-[58px] items-center justify-center rounded-[12px] bg-tend-bg border border-dashed border-tend-border text-[12px] font-medium text-tend-muted hover:border-tend-accent hover:text-tend-text transition cursor-pointer"
                    >
                      + Asset #{slotIdx + 1}
                    </button>
                  );
                }

                return (
                  <div
                    key={token.ticker}
                    className="flex items-center justify-between gap-2 rounded-[12px] bg-tend-panel border border-tend-accent px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${TEND_ASSET_COLORS[slotIdx]}`}
                      />
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 text-[15px] font-semibold text-tend-text leading-tight">
                          <span>{token.ticker}</span>
                          <span className="text-[11px] font-medium text-tend-accent">
                            #{slotIdx + 1}
                          </span>
                        </p>
                        <p className="text-[12px] text-tend-muted truncate">
                          {token.name} · {token.price}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleToken(token.ticker)}
                      aria-label={`Remove ${token.ticker}`}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-tend-chip text-tend-muted hover:text-tend-text cursor-pointer"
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
                    onClick={() => setWeights([...preset.vals])}
                    className="rounded-full bg-tend-chip border border-tend-border px-2.5 py-1 text-[12px] font-medium text-tend-muted hover:text-tend-text hover:bg-tend-chip-active transition cursor-pointer"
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
                    <div className="flex w-[145px] shrink-0 items-center gap-2.5 min-w-0">
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${TEND_ASSET_COLORS[idx]}`}
                      />
                      <span className="text-[15px] font-semibold text-tend-text">
                        {token?.ticker ?? `Slot #${idx + 1}`}
                      </span>
                      <span className="text-[13px] text-tend-muted truncate">
                        {token?.name ?? "Unassigned"}
                      </span>
                    </div>

                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={pct}
                      onChange={(e) => updateWeight(idx, Number(e.target.value))}
                      className="flex-1 h-1.5 cursor-pointer rounded-full accent-[#A6F26B]"
                      style={{ accentColor: TEND_ASSET_HEX[idx] }}
                    />

                    <div className="flex w-[82px] shrink-0 items-center justify-between rounded-[8px] bg-tend-bg border border-tend-border px-2.5 py-1.5">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={pct}
                        onChange={(e) =>
                          updateWeight(idx, Number(e.target.value))
                        }
                        className="w-10 bg-transparent text-[15px] font-semibold text-tend-text outline-none tabular-nums"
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
                      Your wallet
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
                    24 hours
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
                      {selectedTokens[idx]?.ticker ?? `#${idx + 1}`}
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
                value="8% of investor profit (80% cut)"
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
                value="24h (starts at creation)"
              />
              <KeyValueRow
                label="Est. network rent"
                value="~0.018 SOL (vault, mint & 6 ATAs)"
                tone="muted"
              />
            </div>

            <TendPanel className="px-3.5 py-2.5 flex items-center gap-2 text-[13px]">
              <span
                className={`h-2 w-2 rounded-full ${
                  isValid ? "bg-tend-accent" : "bg-tend-warn"
                }`}
              />
              <span className="text-tend-text">
                {isValid
                  ? "Ready: 4 distinct approved assets · Weights total 100%"
                  : "Pick 4 approved assets with non-zero weights totaling 100%"}
              </span>
            </TendPanel>

            <div className="flex flex-col items-center gap-2">
              <PillButton
                variant="primary"
                size="md"
                fullWidth
                className="h-[46px]"
                disabled={!isValid}
                onClick={() => setLaunchedOpen(true)}
              >
                Launch Creator 4 vault
              </PillButton>
              <p className="text-[12px] text-tend-muted">
                Publishes immediately to Discover on Devnet
              </p>
            </div>
          </TendCard>
        </div>
      </div>

      {/* Token Picker Modal (mirrors Figma Create Vault — Select Assets 35:364) */}
      {pickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-tend-ink/80 backdrop-blur-sm p-4"
          onClick={() => setPickerOpen(false)}
        >
          <TendCard
            className="w-full max-w-[620px] p-6 border-tend-border flex flex-col gap-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <ModalHeader
              title="Select approved assets"
              subtitle={`Pick 4 distinct tokens from the Tend allowlist (${selectedTokens.length} / 4 selected)`}
              onClose={() => setPickerOpen(false)}
            />

            {/* Pinned 4 slots */}
            <div className="grid grid-cols-4 gap-2">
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
                    key={tk.ticker}
                    type="button"
                    onClick={() => toggleToken(tk.ticker)}
                    className="flex h-9 items-center justify-between rounded-[10px] bg-tend-panel border border-tend-border px-2.5 text-[13px] text-tend-text cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <span
                        className={`h-2 w-2 rounded-full ${TEND_ASSET_COLORS[i]}`}
                      />
                      {tk.ticker}
                    </span>
                    <span className="text-tend-muted">×</span>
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
                    {cat === "All" ? `All (${ALLOWLIST_TOKENS.length})` : cat}
                  </button>
                );
              })}
            </div>

            {/* Scrollable allowlist rows */}
            <TendPanel className="max-h-[300px] overflow-y-auto divide-y divide-tend-border/40 p-1.5">
              {filteredTokens.map((tk) => {
                const idx = selectedTickers.indexOf(tk.ticker);
                const isSelected = idx !== -1;
                return (
                  <div
                    key={tk.ticker}
                    className="flex items-center justify-between gap-3 rounded-[8px] px-3 py-2.5 hover:bg-tend-chip-active/50 transition"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${
                          isSelected
                            ? TEND_ASSET_COLORS[idx]
                            : "bg-tend-chip border border-tend-border"
                        }`}
                      />
                      <div>
                        <p className="text-[15px] font-semibold text-tend-text leading-tight">
                          {tk.ticker}{" "}
                          <span className="text-[13px] font-normal text-tend-muted">
                            {tk.name}
                          </span>
                        </p>
                        <p className="font-ui text-[11px] text-tend-axis">
                          {tk.mintShort}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="text-[13px] font-medium text-tend-text tabular-nums">
                        {tk.price}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleToken(tk.ticker)}
                        disabled={!isSelected && selectedTickers.length >= 4}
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
              })}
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
                  onClick={() => setSelectedTickers([])}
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

      {/* Launched Receipt Modal (mirrors Figma Create Vault — Launched 35:763) */}
      {launchedOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-tend-ink/80 backdrop-blur-sm p-4"
          onClick={() => setLaunchedOpen(false)}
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
                {vaultName} is live!
              </h2>
              <p className="mt-1 text-[13px] text-tend-muted">
                Preview receipt — on-chain deploy hooks up in the next step.
              </p>
            </div>

            <TendPanel className="w-full p-4 flex flex-col gap-3">
              <AllocationBar weights={weights} size="sm" />
              <div className="flex flex-col gap-2 pt-1">
                <KeyValueRow
                  label="Vault address"
                  value="Ds3m...QBAP ↗"
                  tone="link"
                />
                <KeyValueRow
                  label="Share mint"
                  value="Token-2022 Non-Transferable"
                />
                <KeyValueRow
                  label="Next rebalance"
                  value="Available in 24h"
                  tone="muted"
                />
              </div>
            </TendPanel>

            <div className="flex w-full flex-col gap-2.5">
              <Link
                href="/vault/Ds3mQBPGGxQzAdysAUbo33QQbEtr9Emd4HbdVd1oQBAP"
                className="w-full"
              >
                <PillButton variant="primary" size="md" fullWidth>
                  Make first deposit (1:1 USDC)
                </PillButton>
              </Link>
              <PillButton
                variant="secondary"
                size="md"
                fullWidth
                onClick={() => setLaunchedOpen(false)}
              >
                Close preview
              </PillButton>
            </div>
          </TendCard>
        </div>
      )}
    </div>
  );
}
