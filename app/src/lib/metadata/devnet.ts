import { address, type Address } from "@solana/kit";

export type TokenCategory =
  | "Crypto"
  | "Stocks"
  | "ETFs"
  | "Commodities"
  | "Treasuries";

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
  // Crypto
  "3AsLt1zz2Z84amibg4kVLYh4ahWbfoePYUyEU2y9PH11": {
    mint: address("3AsLt1zz2Z84amibg4kVLYh4ahWbfoePYUyEU2y9PH11"),
    symbol: "tendSOL",
    name: "Tend Solana",
    decimals: 9,
    category: "Crypto",
  },
  AeJmys5ZRkkpeYvWiq1kv2HU5Hi9vNNrN9mRqzJzXNGu: {
    mint: address("AeJmys5ZRkkpeYvWiq1kv2HU5Hi9vNNrN9mRqzJzXNGu"),
    symbol: "tendJUP",
    name: "Tend Jupiter",
    decimals: 6,
    category: "Crypto",
  },
  "8VoS7K9JMUPbrTpCRSWvZH3TPteXsvc6ShLBPHaJQuth": {
    mint: address("8VoS7K9JMUPbrTpCRSWvZH3TPteXsvc6ShLBPHaJQuth"),
    symbol: "tendWIF",
    name: "Tend dogwifhat",
    decimals: 6,
    category: "Crypto",
  },
  "9ZZApbtBVaus5yq9P3CZcNqHdgwVGdnywmumWhb7p1um": {
    mint: address("9ZZApbtBVaus5yq9P3CZcNqHdgwVGdnywmumWhb7p1um"),
    symbol: "tendPYTH",
    name: "Tend Pyth",
    decimals: 6,
    category: "Crypto",
  },
  // Tokenized Equities (Stocks)
  "391qcfVpFDYofBb13An353hFinjy2qAWTqgRMGvru859": {
    mint: address("391qcfVpFDYofBb13An353hFinjy2qAWTqgRMGvru859"),
    symbol: "tendNVDA",
    name: "Tend NVIDIA",
    decimals: 6,
    category: "Stocks",
  },
  "2QJyz8F8sBtC2zzmx5rjjkmPs3CGCQ9FQnU7bFBDUotw": {
    mint: address("2QJyz8F8sBtC2zzmx5rjjkmPs3CGCQ9FQnU7bFBDUotw"),
    symbol: "tendAAPL",
    name: "Tend Apple",
    decimals: 6,
    category: "Stocks",
  },
  "13SwixEpztqRmT3XKwTdN64pnxTsTAkReNFNJmut45qE": {
    mint: address("13SwixEpztqRmT3XKwTdN64pnxTsTAkReNFNJmut45qE"),
    symbol: "tendTSLA",
    name: "Tend Tesla",
    decimals: 6,
    category: "Stocks",
  },
  "4kjwXKspFDVPXSvJSxyGEAh1syebW9VS7mm2c6LaoYRu": {
    mint: address("4kjwXKspFDVPXSvJSxyGEAh1syebW9VS7mm2c6LaoYRu"),
    symbol: "tendMSFT",
    name: "Tend Microsoft",
    decimals: 6,
    category: "Stocks",
  },
  "3xVk4wwi1wgYJrJpgLuz4Kv2S3CuBVCfB2qQ5N85tRYV": {
    mint: address("3xVk4wwi1wgYJrJpgLuz4Kv2S3CuBVCfB2qQ5N85tRYV"),
    symbol: "tendCOIN",
    name: "Tend Coinbase",
    decimals: 6,
    category: "Stocks",
  },
  // Tokenized Index ETFs
  H3RnLs51FzZHwRif8rLY6x5sTrgCiG4JtoB6aF67Jig9: {
    mint: address("H3RnLs51FzZHwRif8rLY6x5sTrgCiG4JtoB6aF67Jig9"),
    symbol: "tendSPY",
    name: "Tend S&P 500",
    decimals: 6,
    category: "ETFs",
  },
  "4iPfZcERKq8JXxtShTykaMBH9ivfaDeGjhmdeyWeUHea": {
    mint: address("4iPfZcERKq8JXxtShTykaMBH9ivfaDeGjhmdeyWeUHea"),
    symbol: "tendQQQ",
    name: "Tend Nasdaq 100",
    decimals: 6,
    category: "ETFs",
  },
  // Tokenized Commodities
  D75HrUGLUEW28LimH3Q9LHL1Ebb2x1P4jQWSQs8vZuti: {
    mint: address("D75HrUGLUEW28LimH3Q9LHL1Ebb2x1P4jQWSQs8vZuti"),
    symbol: "tendGOLD",
    name: "Tend Gold",
    decimals: 6,
    category: "Commodities",
  },
  "5oFZNWQvbXKmG4E32WPQZaiaZ5uD6yrCVYzbzNmaZXC1": {
    mint: address("5oFZNWQvbXKmG4E32WPQZaiaZ5uD6yrCVYzbzNmaZXC1"),
    symbol: "tendSLV",
    name: "Tend Silver",
    decimals: 6,
    category: "Commodities",
  },
  // Tokenized Treasuries
  "6YJewzqVPmjKFiTnjsCqeBEPJqwos2hvQvwu6Kgux117": {
    mint: address("6YJewzqVPmjKFiTnjsCqeBEPJqwos2hvQvwu6Kgux117"),
    symbol: "tendTBILL",
    name: "Tend US Treasury",
    decimals: 6,
    category: "Treasuries",
  },
};

export const SEEDED_VAULT_NAMES: Record<string, string> = {
  Ds3mQBPGGxQzAdysAUbo33QQbEtr9Emd4HbdVd1oQBAP: "Solana Core",
  "5WCJvs7A9PtUa45ez8koopFnQUYZsdXz3K2YM5p9Ppn4": "Equal Split",
  "2SM5fiZ1XHgzSRUowBQqeezHU9Apj21LRpimVtaBDvg2": "All-Weather RWA 4",
};

export const SEEDED_VAULT_THESES: Record<string, string> = {
  Ds3mQBPGGxQzAdysAUbo33QQbEtr9Emd4HbdVd1oQBAP:
    "Core Solana ecosystem conviction: anchored by tendSOL (40%) and tendJUP (30%), with high-beta upside from tendWIF (20%) and oracle infrastructure via tendPYTH (10%).",
  "5WCJvs7A9PtUa45ez8koopFnQUYZsdXz3K2YM5p9Ppn4":
    "Balanced 25/25/25/25 equal-weight basket across four Solana ecosystem assets to reduce single-token concentration while capturing broad upside.",
  "2SM5fiZ1XHgzSRUowBQqeezHU9Apj21LRpimVtaBDvg2":
    "All-weather cross-asset portfolio combining Solana growth (tendSOL) and AI equities (tendNVDA) with defensive inflation & yield hedges in tokenized gold (tendGOLD) and US Treasuries (tendTBILL).",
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
    category: "Crypto",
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
