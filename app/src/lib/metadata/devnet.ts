import { address, type Address } from "@solana/kit";

export type TokenCategory = "Majors" | "DeFi" | "LSTs" | "Memes" | "Infra";

export interface TokenMeta {
  mint: Address;
  symbol: string;
  name: string;
  decimals: number;
  category: TokenCategory;
}

/**
 * Seeded Devnet addresses matching `scripts/devnet-config.json`.
 */
export const DEVNET_USDC_MINT: Address = address(
  process.env.NEXT_PUBLIC_USDC_MINT ??
    "HQDXZHAQixTQcr2mkyRsA5Z1rqThQMeKJam9EqW66PjD",
);

export const SEEDED_TOKENS: Record<string, TokenMeta> = {
  "3AsLt1zz2Z84amibg4kVLYh4ahWbfoePYUyEU2y9PH11": {
    mint: address("3AsLt1zz2Z84amibg4kVLYh4ahWbfoePYUyEU2y9PH11"),
    symbol: "tSOL",
    name: "Test Solana",
    decimals: 9,
    category: "Majors",
  },
  AeJmys5ZRkkpeYvWiq1kv2HU5Hi9vNNrN9mRqzJzXNGu: {
    mint: address("AeJmys5ZRkkpeYvWiq1kv2HU5Hi9vNNrN9mRqzJzXNGu"),
    symbol: "tJUP",
    name: "Test Jupiter",
    decimals: 6,
    category: "DeFi",
  },
  "8VoS7K9JMUPbrTpCRSWvZH3TPteXsvc6ShLBPHaJQuth": {
    mint: address("8VoS7K9JMUPbrTpCRSWvZH3TPteXsvc6ShLBPHaJQuth"),
    symbol: "tWIF",
    name: "Test dogwifhat",
    decimals: 6,
    category: "Memes",
  },
  "9ZZApbtBVaus5yq9P3CZcNqHdgwVGdnywmumWhb7p1um": {
    mint: address("9ZZApbtBVaus5yq9P3CZcNqHdgwVGdnywmumWhb7p1um"),
    symbol: "tPYTH",
    name: "Test Pyth",
    decimals: 6,
    category: "Infra",
  },
};

export const SEEDED_VAULT_NAMES: Record<string, string> = {
  Ds3mQBPGGxQzAdysAUbo33QQbEtr9Emd4HbdVd1oQBAP: "Solana Core",
  "5WCJvs7A9PtUa45ez8koopFnQUYZsdXz3K2YM5p9Ppn4": "Equal Split",
};

export function shortenAddress(addr: string, head = 4, tail = 4): string {
  if (addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
}

/** Resolves human-friendly metadata for any Devnet mint, with clean fallback for newly approved tokens. */
export function getTokenMeta(mint: Address, decimals = 6): TokenMeta {
  const known = SEEDED_TOKENS[mint];
  if (known) return known;
  return {
    mint,
    symbol: mint.slice(0, 4).toUpperCase(),
    name: shortenAddress(mint),
    decimals,
    category: "DeFi",
  };
}

/** Resolves a vault's display name (off-chain metadata -> seeded fallback -> `Vault #id`). */
export function getVaultDisplayName(
  vaultAddress: Address,
  vaultId: bigint,
  offchainNames?: Record<string, string>,
): string {
  return (
    offchainNames?.[vaultAddress] ??
    SEEDED_VAULT_NAMES[vaultAddress] ??
    `Vault #${vaultId.toString()}`
  );
}

/**
 * Builds a deterministic mocked historical share-price series starting at 1.000 USDC
 * and ending at the **real live on-chain share price** so charts stay visually honest
 * alongside the `Mock data` badge.
 */
export function buildAnchoredMockSeries(
  seedKey: string,
  liveSharePrice: number,
  pointCount = 16,
): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seedKey.length; i++) {
    hash ^= seedKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const end = liveSharePrice > 0 ? liveSharePrice : 1.0;
  const start = 1.0;
  const delta = end - start;
  const amplitude = Math.max(Math.abs(delta) * 0.22, 0.008);

  const pts: number[] = [];
  for (let i = 0; i < pointCount; i++) {
    const t = i / (pointCount - 1);
    if (i === 0) {
      pts.push(start);
    } else if (i === pointCount - 1) {
      pts.push(end);
    } else {
      // Deterministic pseudo-random wiggle that smoothly converges to live share price
      hash = Math.imul(hash ^ (i + 1), 16777619);
      const noise = ((hash >>> 0) / 4294967295 - 0.5) * 2;
      const envelope = Math.sin(t * Math.PI);
      const val = start + delta * t + noise * amplitude * envelope;
      pts.push(Math.max(0.01, Number(val.toFixed(4))));
    }
  }
  return pts;
}
