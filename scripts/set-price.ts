import * as anchor from "@coral-xyz/anchor";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import {
  configPda,
  createClient,
  loadKeypair,
  readDevnetConfig,
  type DevnetAssetConfig,
} from "./lib.js";

const PRICE_SCALE = 1_000_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toPriceBaseUnits(usd: number): bigint {
  return BigInt(Math.round(usd * PRICE_SCALE));
}

function fromPriceBaseUnits(raw: anchor.BN): number {
  return Number(raw.toString()) / PRICE_SCALE;
}

function formatUsd(val: number): string {
  return `$${val.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: val < 1 ? 4 : 2,
  })}`;
}

function formatDelta(live: number, baseline: number): string {
  if (baseline <= 0) return "—";
  const pct = ((live - baseline) / baseline) * 100;
  if (Math.abs(pct) < 0.005) return " 0.00%";
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(2)}%`;
}

function findAsset(
  assets: DevnetAssetConfig[],
  query: string,
): DevnetAssetConfig | undefined {
  const q = query.trim().toLowerCase();
  return assets.find(
    (a) =>
      a.symbol.toLowerCase() === q ||
      a.symbol.toLowerCase() === `tend${q}`,
  );
}

function printUsage(assets: DevnetAssetConfig[]): void {
  const symbols = assets.map((a) => a.symbol).join(", ");
  console.log("Tend Devnet Mock Price Helper (IX-08 set_price)\n");
  console.log("Usage:");
  console.log("  npm run price -- list");
  console.log("  npm run price -- <symbol> <usdPrice> [<symbol2> <usdPrice2> ...]");
  console.log("  npm run price -- reset\n");
  console.log("Examples:");
  console.log("  npm run price -- tendSOL 210");
  console.log("  npm run price -- SOL 210 NVDA 180");
  console.log("  npm run price -- reset\n");
  console.log(`Available assets (${assets.length}): ${symbols}`);
}

async function main() {
  const cfg = readDevnetConfig();
  if (!cfg || cfg.assets.length === 0) {
    throw new Error(
      "scripts/devnet-config.json is missing or has no assets. Run `npm run seed` first.",
    );
  }

  const args = process.argv.slice(2);
  if (args.length === 0 || args[0] === "-h" || args[0] === "--help") {
    printUsage(cfg.assets);
    return;
  }

  const admin = loadKeypair();
  const { program } = createClient(admin);
  const configKey = configPda();
  const feedKeys = cfg.assets.map((a) => new PublicKey(a.priceFeed));

  const cmd = args[0].toLowerCase();

  // --- Command 1: list ---
  if (cmd === "list") {
    const accounts = await program.account.mockPrice.fetchMultiple(feedKeys);
    console.log("Tend Devnet Live Asset Prices (MockPrice PDAs)\n");
    console.log(
      `${"SYMBOL".padEnd(11)} ${"CATEGORY".padEnd(12)} ${"LIVE USDC".padStart(11)} ${"BASELINE".padStart(11)} ${"DELTA".padStart(10)}`,
    );
    console.log("-".repeat(59));

    let changedCount = 0;
    cfg.assets.forEach((asset, i) => {
      const acct = accounts[i];
      const live = acct ? fromPriceBaseUnits(acct.price) : null;
      const liveStr = live !== null ? formatUsd(live) : "UNSET";
      const baseStr = formatUsd(asset.initialPriceUsdc);
      const deltaStr =
        live !== null ? formatDelta(live, asset.initialPriceUsdc) : "—";
      const isChanged =
        live !== null &&
        Math.abs(live - asset.initialPriceUsdc) > 1e-6;
      if (isChanged) changedCount++;

      console.log(
        `${asset.symbol.padEnd(11)} ${(asset.category ?? "Crypto").padEnd(12)} ${liveStr.padStart(11)} ${baseStr.padStart(11)} ${deltaStr.padStart(10)}${isChanged ? " *" : ""}`,
      );
    });

    console.log(
      `\n${changedCount === 0 ? "All assets are at baseline." : `${changedCount} asset(s) differ from baseline (*). Run \`npm run price -- reset\` to restore.`}`,
    );
    return;
  }

  // Verify admin signer before sending any IX-08 transaction.
  const config = await program.account.config.fetch(configKey);
  if (!config.admin.equals(admin.publicKey)) {
    throw new Error(
      `Local keypair (${admin.publicKey.toBase58()}) does not match on-chain config.admin (${config.admin.toBase58()}).`,
    );
  }

  // --- Command 2: reset ---
  if (cmd === "reset") {
    const accounts = await program.account.mockPrice.fetchMultiple(feedKeys);
    let updated = 0;

    for (let i = 0; i < cfg.assets.length; i++) {
      const asset = cfg.assets[i];
      const acct = accounts[i];
      const targetUnits = toPriceBaseUnits(asset.initialPriceUsdc);
      const currentUnits = acct ? BigInt(acct.price.toString()) : 0n;

      if (currentUnits === targetUnits) continue;

      const sig = await program.methods
        .setPrice(new anchor.BN(targetUnits.toString()))
        .accountsStrict({
          admin: admin.publicKey,
          config: configKey,
          mint: new PublicKey(asset.mint),
          priceFeed: new PublicKey(asset.priceFeed),
          systemProgram: SystemProgram.programId,
        })
        .rpc();

      const oldVal = acct ? formatUsd(fromPriceBaseUnits(acct.price)) : "UNSET";
      console.log(
        `[reset] ${asset.symbol}: ${oldVal} -> ${formatUsd(asset.initialPriceUsdc)}`,
      );
      console.log(
        `        https://explorer.solana.com/tx/${sig}?cluster=devnet`,
      );
      updated++;
      await sleep(400);
    }

    if (updated === 0) {
      console.log("All 14 assets are already at their baseline prices.");
    } else {
      console.log(`\nReset ${updated} asset(s) back to baseline.`);
    }
    return;
  }

  // --- Command 3: set one or more `<symbol> <usdPrice>` pairs ---
  if (args.length % 2 !== 0) {
    printUsage(cfg.assets);
    throw new Error(
      "Expected `<symbol> <usdPrice>` pairs (e.g. `npm run price -- tendSOL 210`).",
    );
  }

  const updates: Array<{
    asset: DevnetAssetConfig;
    usd: number;
    baseUnits: bigint;
  }> = [];

  for (let i = 0; i < args.length; i += 2) {
    const symbolArg = args[i];
    const priceArg = args[i + 1];
    const asset = findAsset(cfg.assets, symbolArg);
    if (!asset) {
      throw new Error(
        `Unknown asset "${symbolArg}". Available: ${cfg.assets.map((a) => a.symbol).join(", ")}`,
      );
    }

    const usd = Number(priceArg);
    if (!Number.isFinite(usd) || usd <= 0) {
      throw new Error(
        `Invalid price "${priceArg}" for ${asset.symbol}. Must be a positive number.`,
      );
    }

    const baseUnits = toPriceBaseUnits(usd);
    if (baseUnits <= 0n) {
      throw new Error(
        `Price "${priceArg}" for ${asset.symbol} is too small (minimum $0.000001).`,
      );
    }

    updates.push({ asset, usd, baseUnits });
  }

  for (const { asset, usd, baseUnits } of updates) {
    const feedKey = new PublicKey(asset.priceFeed);
    const prevAcct = await program.account.mockPrice
      .fetch(feedKey)
      .catch(() => null);
    const prevUsd = prevAcct ? fromPriceBaseUnits(prevAcct.price) : null;

    const sig = await program.methods
      .setPrice(new anchor.BN(baseUnits.toString()))
      .accountsStrict({
        admin: admin.publicKey,
        config: configKey,
        mint: new PublicKey(asset.mint),
        priceFeed: feedKey,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    const prevStr = prevUsd !== null ? formatUsd(prevUsd) : "UNSET";
    console.log(
      `[IX-08] ${asset.symbol}: ${prevStr} -> ${formatUsd(usd)} (${formatDelta(usd, asset.initialPriceUsdc)} vs baseline ${formatUsd(asset.initialPriceUsdc)})`,
    );
    console.log(
      `        https://explorer.solana.com/tx/${sig}?cluster=devnet`,
    );
    if (updates.length > 1) await sleep(400);
  }
}

main().catch((err) => {
  console.error("set-price failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
