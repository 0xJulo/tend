import * as anchor from "@coral-xyz/anchor";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createMint,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import { ComputeBudgetProgram, PublicKey, SystemProgram } from "@solana/web3.js";
import {
  type DevnetAssetConfig,
  type DevnetConfig,
  type DevnetVaultConfig,
  PROGRAM_ID,
  approvedAssetPda,
  configPda,
  createClient,
  loadKeypair,
  priceFeedPda,
  readDevnetConfig,
  reservePda,
  shareMintPda,
  userPositionPda,
  vaultPda,
  writeDevnetConfig,
} from "./lib.js";

const SAMPLE_ASSETS = [
  { symbol: "tSOL", name: "Test Solana", decimals: 9, priceUsdc: 150.0, reserveWholeTokens: 10_000 },
  { symbol: "tJUP", name: "Test Jupiter", decimals: 6, priceUsdc: 1.0, reserveWholeTokens: 1_000_000 },
  { symbol: "tWIF", name: "Test dogwifhat", decimals: 6, priceUsdc: 2.5, reserveWholeTokens: 500_000 },
  { symbol: "tPYTH", name: "Test Pyth", decimals: 6, priceUsdc: 0.4, reserveWholeTokens: 2_000_000 },
] as const;

const SAMPLE_VAULTS = [
  { vaultId: 1, name: "Solana Core", weightsBps: [4_000, 3_000, 2_000, 1_000] },
  { vaultId: 2, name: "Equal Split", weightsBps: [2_500, 2_500, 2_500, 2_500] },
] as const;

/** Convert a human USDC price (e.g. 2.50) into 6-decimal base units (2_500_000). */
function usdcBaseUnits(amount: number): bigint {
  return BigInt(Math.round(amount * 1_000_000));
}

/** Gentle pause between RPC writes so Solana's free public devnet RPC doesn't rate-limit (429). */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const admin = loadKeypair();
  const { connection, program } = createClient(admin);
  const treasury = admin.publicKey;
  const configKey = configPda();
  const reserveKey = reservePda();

  console.log("Tend Devnet Seed Script");
  console.log("  Program ID:", PROGRAM_ID.toBase58());
  console.log("  Admin:     ", admin.publicKey.toBase58());
  console.log("  Reserve:   ", reserveKey.toBase58());

  const existing = readDevnetConfig();

  // 1. Create or reuse Test USDC (6 decimals) and the 4 sample SPL tokens.
  let usdcMint: PublicKey;
  if (existing?.usdcMint) {
    usdcMint = new PublicKey(existing.usdcMint);
    console.log("\n1. Reusing Test USDC:", usdcMint.toBase58());
  } else {
    usdcMint = await createMint(connection, admin, admin.publicKey, null, 6);
    console.log("\n1. Created Test USDC:", usdcMint.toBase58());
  }

  const assets: DevnetAssetConfig[] = [];
  for (let i = 0; i < SAMPLE_ASSETS.length; i++) {
    const spec = SAMPLE_ASSETS[i];
    const saved = existing?.assets?.[i];
    let mint: PublicKey;
    if (saved?.mint) {
      mint = new PublicKey(saved.mint);
      console.log(`   Reusing ${spec.symbol}:`, mint.toBase58());
    } else {
      mint = await createMint(connection, admin, admin.publicKey, null, spec.decimals);
      console.log(`   Created ${spec.symbol}:`, mint.toBase58());
    }
    assets.push({
      symbol: spec.symbol,
      name: spec.name,
      mint: mint.toBase58(),
      decimals: spec.decimals,
      initialPriceUsdc: spec.priceUsdc,
      priceFeed: priceFeedPda(mint).toBase58(),
      approvedAsset: approvedAssetPda(mint).toBase58(),
    });
  }

  // Save mints right away so re-running never creates duplicate mints on a partial failure.
  const cfg: DevnetConfig = {
    cluster: "devnet",
    programId: PROGRAM_ID.toBase58(),
    admin: admin.publicKey.toBase58(),
    treasury: treasury.toBase58(),
    config: configKey.toBase58(),
    reserve: reserveKey.toBase58(),
    usdcMint: usdcMint.toBase58(),
    assets,
    vaults: existing?.vaults ?? [],
  };
  writeDevnetConfig(cfg);

  // 2. Initialize Config PDA (IX-01) if not already initialized.
  console.log("\n2. Checking Config PDA...");
  if (await connection.getAccountInfo(configKey)) {
    console.log("   Config already initialized:", configKey.toBase58());
  } else {
    const sig = await program.methods
      .initializeConfig(
        new anchor.BN(60), // 60s rebalance cooldown
        treasury,
        50, // 0.50% deposit fee
        1_000, // 10% performance fee
        2_000 // 20% of perf fee to treasury (80% to creator)
      )
      .accountsStrict({
        admin: admin.publicKey,
        usdcMint,
        config: configKey,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    console.log("   Initialized Config:", sig);
  }

  // 3. Approve each asset (IX-02) and set its initial mock price (IX-08).
  console.log("\n3. Approving assets & setting mock prices...");
  for (const asset of assets) {
    const mint = new PublicKey(asset.mint);
    const approvedKey = new PublicKey(asset.approvedAsset);
    const feedKey = new PublicKey(asset.priceFeed);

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
      console.log(`   Approved ${asset.symbol}:`, sig);
    } else {
      console.log(`   ${asset.symbol} already approved`);
    }

    if (!(await connection.getAccountInfo(feedKey))) {
      const priceUnits = new anchor.BN(usdcBaseUnits(asset.initialPriceUsdc).toString());
      const priceSig = await program.methods
        .setPrice(priceUnits)
        .accountsStrict({
          admin: admin.publicKey,
          config: configKey,
          mint,
          priceFeed: feedKey,
          systemProgram: SystemProgram.programId,
        })
        .rpc();
      console.log(`   Set ${asset.symbol} price = $${asset.initialPriceUsdc}:`, priceSig);
      await sleep(500);
    } else {
      console.log(`   ${asset.symbol} price already set`);
    }
  }

  // 4. Stock the Reserve PDA (Test USDC + 4 sample tokens) and ensure Treasury USDC ATA exists.
  console.log("\n4. Funding Reserve PDA & Treasury USDC ATA...");
  const treasuryUsdcAta = await getOrCreateAssociatedTokenAccount(
    connection,
    admin,
    usdcMint,
    treasury
  );
  const reserveUsdcAta = await getOrCreateAssociatedTokenAccount(
    connection,
    admin,
    usdcMint,
    reserveKey,
    true // allowOwnerOffCurve for PDA
  );
  const targetReserveUsdc = usdcBaseUnits(1_000_000);
  if (reserveUsdcAta.amount < targetReserveUsdc) {
    await mintTo(
      connection,
      admin,
      usdcMint,
      reserveUsdcAta.address,
      admin,
      targetReserveUsdc - reserveUsdcAta.amount
    );
    console.log("   Funded Reserve with 1,000,000 Test USDC");
  }

  for (let i = 0; i < assets.length; i++) {
    const mint = new PublicKey(assets[i].mint);
    const spec = SAMPLE_ASSETS[i];
    const reserveAta = await getOrCreateAssociatedTokenAccount(
      connection,
      admin,
      mint,
      reserveKey,
      true
    );
    const target = BigInt(spec.reserveWholeTokens) * 10n ** BigInt(spec.decimals);
    if (reserveAta.amount < target) {
      await mintTo(connection, admin, mint, reserveAta.address, admin, target - reserveAta.amount);
      console.log(`   Funded Reserve with ${spec.reserveWholeTokens.toLocaleString()} ${spec.symbol}`);
      await sleep(500);
    }
  }

  // 5. Create sample Creator 4 vaults (IX-03) with 400k CU limit.
  console.log("\n5. Creating sample Creator 4 vaults...");
  const vaults: DevnetVaultConfig[] = [];
  for (const v of SAMPLE_VAULTS) {
    const vKey = vaultPda(admin.publicKey, v.vaultId);
    const sMint = shareMintPda(vKey);

    if (!(await connection.getAccountInfo(vKey))) {
      const creatorShares = getAssociatedTokenAddressSync(
        sMint,
        admin.publicKey,
        false,
        TOKEN_2022_PROGRAM_ID
      );
      const treasuryShares = getAssociatedTokenAddressSync(
        sMint,
        treasury,
        false,
        TOKEN_2022_PROGRAM_ID
      );

      const remainingAccounts = assets.flatMap((a) => {
        const mint = new PublicKey(a.mint);
        return [
          { pubkey: mint, isWritable: false, isSigner: false },
          { pubkey: new PublicKey(a.approvedAsset), isWritable: false, isSigner: false },
          {
            pubkey: getAssociatedTokenAddressSync(mint, vKey, true),
            isWritable: true,
            isSigner: false,
          },
        ];
      });

      const sig = await program.methods
        .createVault(new anchor.BN(v.vaultId), [...v.weightsBps])
        .accountsStrict({
          creator: admin.publicKey,
          config: configKey,
          treasury,
          vault: vKey,
          shareMint: sMint,
          creatorShares,
          treasuryShares,
          usdcMint,
          tokenProgram: TOKEN_PROGRAM_ID,
          token2022Program: TOKEN_2022_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .remainingAccounts(remainingAccounts)
        .preInstructions([ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 })])
        .rpc();
      console.log(`   Created Vault #${v.vaultId} (${v.name}):`, sig);
    } else {
      console.log(`   Vault #${v.vaultId} (${v.name}) already exists:`, vKey.toBase58());
    }

    vaults.push({
      vaultId: v.vaultId,
      name: v.name,
      creator: admin.publicKey.toBase58(),
      vault: vKey.toBase58(),
      shareMint: sMint.toBase58(),
      weightsBps: [...v.weightsBps],
    });
  }

  cfg.vaults = vaults;
  writeDevnetConfig(cfg);

  // 6. Make an initial 100 Test USDC seed deposit into Vault #1 (IX-04) if it has 0 shares.
  console.log("\n6. Seeding initial 100 Test USDC into Vault #1...");
  const v1 = new PublicKey(vaults[0].vault);
  const sMint1 = new PublicKey(vaults[0].shareMint);
  const supplyInfo = await connection.getTokenSupply(sMint1);

  if (BigInt(supplyInfo.value.amount) === 0n) {
    const seedAmount = usdcBaseUnits(100);
    await mintTo(connection, admin, usdcMint, treasuryUsdcAta.address, admin, seedAmount);

    const userShares = getAssociatedTokenAddressSync(
      sMint1,
      admin.publicKey,
      false,
      TOKEN_2022_PROGRAM_ID
    );
    const remainingAccounts = assets.flatMap((a) => {
      const mint = new PublicKey(a.mint);
      return [
        { pubkey: new PublicKey(a.approvedAsset), isWritable: false, isSigner: false },
        { pubkey: new PublicKey(a.priceFeed), isWritable: false, isSigner: false },
        { pubkey: getAssociatedTokenAddressSync(mint, v1, true), isWritable: true, isSigner: false },
        {
          pubkey: getAssociatedTokenAddressSync(mint, reserveKey, true),
          isWritable: true,
          isSigner: false,
        },
      ];
    });

    const sig = await program.methods
      .deposit(new anchor.BN(seedAmount.toString()), new anchor.BN(0))
      .accountsStrict({
        user: admin.publicKey,
        config: configKey,
        vault: v1,
        shareMint: sMint1,
        userUsdc: treasuryUsdcAta.address,
        userShares,
        userPosition: userPositionPda(v1, admin.publicKey),
        treasuryUsdc: treasuryUsdcAta.address,
        reserve: reserveKey,
        reserveUsdc: reserveUsdcAta.address,
        tokenProgram: TOKEN_PROGRAM_ID,
        token2022Program: TOKEN_2022_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .remainingAccounts(remainingAccounts)
      .rpc();
    console.log("   Deposited 100 Test USDC into Vault #1:", sig);
  } else {
    console.log("   Vault #1 already has shares:", supplyInfo.value.uiAmountString);
  }

  console.log("\nDone! Saved public addresses to scripts/devnet-config.json.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
