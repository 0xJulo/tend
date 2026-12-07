import * as anchor from "@coral-xyz/anchor";
import {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import {
  PublicKey,
  SYSVAR_RENT_PUBKEY,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  type DevnetAssetConfig,
  approvedAssetPda,
  configPda,
  createClient,
  loadKeypair,
  priceFeedPda,
  readDevnetConfig,
  reservePda,
  writeDevnetConfig,
} from "./lib.js";

const METAPLEX_TOKEN_METADATA_PROGRAM_ID = new PublicKey(
  "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s"
);

const EXISTING_METADATA_SPECS = [
  {
    mintAddress: "usdc",
    symbol: "tendUSDC",
    name: "Tend USDC",
    category: "Cash",
  },
  {
    mintAddress: "3AsLt1zz2Z84amibg4kVLYh4ahWbfoePYUyEU2y9PH11",
    symbol: "tendSOL",
    name: "Tend Solana",
    category: "Crypto",
  },
  {
    mintAddress: "AeJmys5ZRkkpeYvWiq1kv2HU5Hi9vNNrN9mRqzJzXNGu",
    symbol: "tendJUP",
    name: "Tend Jupiter",
    category: "Crypto",
  },
  {
    mintAddress: "8VoS7K9JMUPbrTpCRSWvZH3TPteXsvc6ShLBPHaJQuth",
    symbol: "tendWIF",
    name: "Tend dogwifhat",
    category: "Crypto",
  },
  {
    mintAddress: "9ZZApbtBVaus5yq9P3CZcNqHdgwVGdnywmumWhb7p1um",
    symbol: "tendPYTH",
    name: "Tend Pyth",
    category: "Crypto",
  },
] as const;

interface RwaTokenSpec {
  symbol: string;
  name: string;
  category: "Stocks" | "ETFs" | "Commodities" | "Treasuries";
  decimals: number;
  priceUsdc: number;
  reserveWholeTokens: number;
}

const RWA_TOKENS: readonly RwaTokenSpec[] = [
  // Tokenized Equities
  { symbol: "tendNVDA", name: "Tend NVIDIA", category: "Stocks", decimals: 6, priceUsdc: 135.0, reserveWholeTokens: 50_000 },
  { symbol: "tendAAPL", name: "Tend Apple", category: "Stocks", decimals: 6, priceUsdc: 230.0, reserveWholeTokens: 50_000 },
  { symbol: "tendTSLA", name: "Tend Tesla", category: "Stocks", decimals: 6, priceUsdc: 340.0, reserveWholeTokens: 50_000 },
  { symbol: "tendMSFT", name: "Tend Microsoft", category: "Stocks", decimals: 6, priceUsdc: 420.0, reserveWholeTokens: 50_000 },
  { symbol: "tendCOIN", name: "Tend Coinbase", category: "Stocks", decimals: 6, priceUsdc: 280.0, reserveWholeTokens: 50_000 },
  // Tokenized Index ETFs
  { symbol: "tendSPY", name: "Tend S&P 500", category: "ETFs", decimals: 6, priceUsdc: 600.0, reserveWholeTokens: 20_000 },
  { symbol: "tendQQQ", name: "Tend Nasdaq 100", category: "ETFs", decimals: 6, priceUsdc: 510.0, reserveWholeTokens: 20_000 },
  // Tokenized Commodities
  { symbol: "tendGOLD", name: "Tend Gold", category: "Commodities", decimals: 6, priceUsdc: 2650.0, reserveWholeTokens: 10_000 },
  { symbol: "tendSLV", name: "Tend Silver", category: "Commodities", decimals: 6, priceUsdc: 31.0, reserveWholeTokens: 200_000 },
  // Tokenized Treasuries
  { symbol: "tendTBILL", name: "Tend US Treasury", category: "Treasuries", decimals: 6, priceUsdc: 100.5, reserveWholeTokens: 100_000 },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function usdcBaseUnits(amount: number): bigint {
  return BigInt(Math.round(amount * 1_000_000));
}

function metadataPda(mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [
      Buffer.from("metadata"),
      METAPLEX_TOKEN_METADATA_PROGRAM_ID.toBuffer(),
      mint.toBuffer(),
    ],
    METAPLEX_TOKEN_METADATA_PROGRAM_ID
  )[0];
}

function encodeBorshString(value: string): Buffer {
  const bytes = Buffer.from(value, "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32LE(bytes.length, 0);
  return Buffer.concat([len, bytes]);
}

/**
 * Builds a Metaplex Token Metadata `CreateMetadataAccountV3` instruction (discriminator = 33).
 */
function buildCreateMetadataV3Ix(params: {
  mint: PublicKey;
  mintAuthority: PublicKey;
  payer: PublicKey;
  updateAuthority: PublicKey;
  name: string;
  symbol: string;
  uri?: string;
}): TransactionInstruction {
  const metadata = metadataPda(params.mint);
  const sellerFeeBps = Buffer.alloc(2);
  sellerFeeBps.writeUInt16LE(0, 0);

  const data = Buffer.concat([
    Buffer.from([33]), // CreateMetadataAccountV3
    encodeBorshString(params.name),
    encodeBorshString(params.symbol),
    encodeBorshString(params.uri ?? ""),
    sellerFeeBps,
    Buffer.from([0]), // creators: None
    Buffer.from([0]), // collection: None
    Buffer.from([0]), // uses: None
    Buffer.from([1]), // isMutable: true
    Buffer.from([0]), // collectionDetails: None
  ]);

  return new TransactionInstruction({
    programId: METAPLEX_TOKEN_METADATA_PROGRAM_ID,
    keys: [
      { pubkey: metadata, isSigner: false, isWritable: true },
      { pubkey: params.mint, isSigner: false, isWritable: false },
      { pubkey: params.mintAuthority, isSigner: true, isWritable: false },
      { pubkey: params.payer, isSigner: true, isWritable: true },
      { pubkey: params.updateAuthority, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
    ],
    data,
  });
}

async function ensureTokenMetadata(
  connection: anchor.web3.Connection,
  admin: anchor.web3.Keypair,
  mint: PublicKey,
  name: string,
  symbol: string
): Promise<void> {
  const pda = metadataPda(mint);
  const existing = await connection.getAccountInfo(pda);
  if (existing) {
    console.log(`   [metadata] ${symbol} already exists (${pda.toBase58()})`);
    return;
  }

  const ix = buildCreateMetadataV3Ix({
    mint,
    mintAuthority: admin.publicKey,
    payer: admin.publicKey,
    updateAuthority: admin.publicKey,
    name,
    symbol,
  });
  const tx = new Transaction().add(ix);
  const sig = await sendAndConfirmTransaction(connection, tx, [admin], {
    commitment: "confirmed",
  });
  console.log(`   [metadata] Created ${symbol} ("${name}"): ${sig}`);
  await sleep(500);
}

async function main() {
  const cfg = readDevnetConfig();
  if (!cfg) {
    throw new Error("scripts/devnet-config.json not found — run `npm run seed` first.");
  }

  const admin = loadKeypair();
  const { connection, program } = createClient(admin);
  const configKey = configPda();
  const reserveKey = reservePda();

  const balanceLamports = await connection.getBalance(admin.publicKey);
  console.log("Tend Devnet Metadata + RWA Seeder");
  console.log("  Admin:   ", admin.publicKey.toBase58());
  console.log("  Balance: ", (balanceLamports / 1e9).toFixed(4), "SOL");

  // -------------------------------------------------------------------------
  // Pass 1: Attach Metaplex Token Metadata to existing 5 SPL tokens
  // -------------------------------------------------------------------------
  console.log("\n1. Attaching Metaplex metadata to existing 5 tokens...");
  await ensureTokenMetadata(
    connection,
    admin,
    new PublicKey(cfg.usdcMint),
    "Tend USDC",
    "tendUSDC"
  );

  for (const asset of cfg.assets) {
    const spec = EXISTING_METADATA_SPECS.find(
      (s) => s.mintAddress === asset.mint,
    );
    if (spec) {
      asset.symbol = spec.symbol;
      asset.name = spec.name;
      asset.category = spec.category;
      await ensureTokenMetadata(
        connection,
        admin,
        new PublicKey(asset.mint),
        spec.name,
        spec.symbol
      );
    }
  }
  writeDevnetConfig(cfg);

  // -------------------------------------------------------------------------
  // Pass 2: Seed, name, approve, price, and fund all 10 new RWA tokens
  // -------------------------------------------------------------------------
  console.log("\n2. Seeding 10 new RWA tokens (mint + metadata + approve + price + reserve)...");
  for (const spec of RWA_TOKENS) {
    console.log(`\n-> ${spec.symbol} (${spec.name} · ${spec.category})`);

    let entry = cfg.assets.find((a) => a.symbol === spec.symbol);
    let mint: PublicKey;

    if (entry) {
      mint = new PublicKey(entry.mint);
      console.log(`   Reusing mint: ${mint.toBase58()}`);
    } else {
      mint = await createMint(
        connection,
        admin,
        admin.publicKey,
        null,
        spec.decimals
      );
      console.log(`   Created mint: ${mint.toBase58()}`);
      entry = {
        symbol: spec.symbol,
        name: spec.name,
        category: spec.category,
        mint: mint.toBase58(),
        decimals: spec.decimals,
        initialPriceUsdc: spec.priceUsdc,
        priceFeed: priceFeedPda(mint).toBase58(),
        approvedAsset: approvedAssetPda(mint).toBase58(),
      };
      cfg.assets.push(entry);
      // Persist immediately so a partial run never creates duplicate mints.
      writeDevnetConfig(cfg);
      await sleep(500);
    }

    // 2a. Metaplex Token Metadata
    await ensureTokenMetadata(connection, admin, mint, spec.name, spec.symbol);

    // 2b. IX-02 approve_asset
    const approvedKey = new PublicKey(entry.approvedAsset);
    const feedKey = new PublicKey(entry.priceFeed);
    if (!(await connection.getAccountInfo(approvedKey))) {
      const sig = await program.methods
        .approveAsset()
        .accountsStrict({
          admin: admin.publicKey,
          config: configKey,
          mint,
          priceFeed: feedKey,
          approvedAsset: approvedKey,
          systemProgram: SystemProgram.programId,
        })
        .rpc();
      console.log(`   [IX-02] Approved: ${sig}`);
      await sleep(500);
    } else {
      console.log("   [IX-02] Already approved");
    }

    // 2c. IX-08 set_price
    if (!(await connection.getAccountInfo(feedKey))) {
      const priceUnits = new anchor.BN(usdcBaseUnits(spec.priceUsdc).toString());
      const sig = await program.methods
        .setPrice(priceUnits)
        .accountsStrict({
          admin: admin.publicKey,
          config: configKey,
          mint,
          priceFeed: feedKey,
          systemProgram: SystemProgram.programId,
        })
        .rpc();
      console.log(`   [IX-08] Price set to $${spec.priceUsdc}: ${sig}`);
      await sleep(500);
    } else {
      console.log("   [IX-08] Price feed already set");
    }

    // 2d. Fund Reserve PDA ATA
    const reserveAta = await getOrCreateAssociatedTokenAccount(
      connection,
      admin,
      mint,
      reserveKey,
      true
    );
    const target = BigInt(spec.reserveWholeTokens) * 10n ** BigInt(spec.decimals);
    if (reserveAta.amount < target) {
      const sig = await mintTo(
        connection,
        admin,
        mint,
        reserveAta.address,
        admin,
        target - reserveAta.amount
      );
      console.log(
        `   [reserve] Funded ${spec.reserveWholeTokens.toLocaleString()} ${spec.symbol}: ${sig}`
      );
      await sleep(500);
    } else {
      console.log("   [reserve] Already funded");
    }
  }

  writeDevnetConfig(cfg);
  const endBalance = await connection.getBalance(admin.publicKey);
  console.log("\nDone!");
  console.log(`  Total approved assets in devnet-config.json: ${cfg.assets.length}`);
  console.log(`  Remaining admin SOL: ${(endBalance / 1e9).toFixed(4)} SOL`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
