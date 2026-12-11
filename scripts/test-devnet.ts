import assert from "node:assert/strict";
import * as anchor from "@coral-xyz/anchor";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import { ComputeBudgetProgram, PublicKey, SystemProgram } from "@solana/web3.js";
import {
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
} from "./lib.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<string | void>) {
  const start = Date.now();
  try {
    const note = await fn();
    const ms = Date.now() - start;
    console.log(`  ✓ ${name} (${ms}ms)${note ? ` — ${note}` : ""}`);
    passed++;
  } catch (err) {
    const ms = Date.now() - start;
    console.error(`  ✗ ${name} (${ms}ms)`);
    console.error("   ", err instanceof Error ? err.message : err);
    failed++;
  }
  await sleep(600); // Gentle pacing for public devnet RPC
}

async function expectError(fn: () => Promise<unknown>, expectedSubstring: string) {
  let threw = false;
  try {
    await fn();
  } catch (err) {
    threw = true;
    const msg = String(err);
    assert.ok(
      msg.includes(expectedSubstring),
      `Expected error containing "${expectedSubstring}", got: ${msg}`
    );
  }
  assert.ok(threw, `Expected transaction to fail with "${expectedSubstring}", but it succeeded`);
}

async function main() {
  const cfg = readDevnetConfig();
  if (!cfg) {
    throw new Error("Missing scripts/devnet-config.json — run `npm run seed` first.");
  }

  const payer = loadKeypair();
  const { connection, program } = createClient(payer);
  const configKey = configPda();
  const reserveKey = reservePda();
  const usdcMint = new PublicKey(cfg.usdcMint);
  const assets = cfg.assets.slice(0, 4);
  const assetMints = assets.map((a) => new PublicKey(a.mint));

  // Unique vault ID per run so this devnet test suite is repeatable & non-destructive.
  const vaultId = Math.floor(Date.now() / 1000);
  const vaultKey = vaultPda(payer.publicKey, vaultId);
  const shareMint = shareMintPda(vaultKey);
  const userShares = getAssociatedTokenAddressSync(
    shareMint,
    payer.publicKey,
    false,
    TOKEN_2022_PROGRAM_ID
  );
  const userPosKey = userPositionPda(vaultKey, payer.publicKey);

  const configAccount = await program.account.config.fetch(configKey);
  const treasury = configAccount.treasury;
  const treasuryShares = getAssociatedTokenAddressSync(
    shareMint,
    treasury,
    false,
    TOKEN_2022_PROGRAM_ID
  );
  const userUsdcAta = await getOrCreateAssociatedTokenAccount(
    connection,
    payer,
    usdcMint,
    payer.publicKey
  );
  const treasuryUsdcAta = getAssociatedTokenAddressSync(usdcMint, treasury);
  const reserveUsdcAta = getAssociatedTokenAddressSync(usdcMint, reserveKey, true);

  const assetsWithReserve = assetMints.flatMap((mint) => [
    { pubkey: approvedAssetPda(mint), isWritable: false, isSigner: false },
    { pubkey: priceFeedPda(mint), isWritable: false, isSigner: false },
    { pubkey: getAssociatedTokenAddressSync(mint, vaultKey, true), isWritable: true, isSigner: false },
    { pubkey: getAssociatedTokenAddressSync(mint, reserveKey, true), isWritable: true, isSigner: false },
  ]);

  console.log("\nTend — Live Solana Devnet Integration Test Suite");
  console.log(`  Program ID: ${PROGRAM_ID.toBase58()}`);
  console.log(`  Wallet:     ${payer.publicKey.toBase58()}`);
  console.log(`  Test Vault: #${vaultId} (${vaultKey.toBase58()})\n`);

  // 1. Verify Config PDA, canonical USDC mint, and 4 ApprovedAsset + MockPrice feeds
  await runTest("1. Config PDA & 4 approved assets with live MockPrice feeds", async () => {
    assert.equal(configAccount.usdcMint.toBase58(), usdcMint.toBase58());
    assert.ok(configAccount.depositFeeBps <= 1_000);
    assert.ok(configAccount.performanceFeeBps <= 5_000);
    for (const mint of assetMints) {
      const approved = await program.account.approvedAsset.fetch(approvedAssetPda(mint));
      const feed = await program.account.mockPrice.fetch(priceFeedPda(mint));
      assert.equal(approved.active, true);
      assert.ok(feed.price.gt(new anchor.BN(0)));
    }
    return `4/4 active & priced`;
  });

  // 2. IX-03: Create a fresh Creator 4 vault on Devnet (Token-2022 share mint + 6 ATAs)
  await runTest("2. IX-03 create_vault (Token-2022 NonTransferable + PermanentDelegate)", async () => {
    const remainingAccounts = assetMints.flatMap((mint) => [
      { pubkey: mint, isWritable: false, isSigner: false },
      { pubkey: approvedAssetPda(mint), isWritable: false, isSigner: false },
      { pubkey: getAssociatedTokenAddressSync(mint, vaultKey, true), isWritable: true, isSigner: false },
    ]);

    const sig = await program.methods
      .createVault(new anchor.BN(vaultId), [4_000, 3_000, 2_000, 1_000])
      .accountsStrict({
        creator: payer.publicKey,
        config: configKey,
        treasury,
        vault: vaultKey,
        shareMint,
        creatorShares: userShares,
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

    const vaultAcc = await program.account.vault.fetch(vaultKey);
    assert.equal(vaultAcc.assets.length, 4);
    assert.equal(vaultAcc.shareMint.toBase58(), shareMint.toBase58());
    return `tx ${sig.slice(0, 10)}...`;
  });

  // 3. IX-04: Deposit 20 tendUSDC into the new vault
  let sharesMinted = 0n;
  await runTest("3. IX-04 deposit (20 tendUSDC -> 4 vault assets + Token-2022 shares + HWM)", async () => {
    const depositAmount = 20_000_000n; // 20 tendUSDC
    await mintTo(connection, payer, usdcMint, userUsdcAta.address, payer, depositAmount);

    const sig = await program.methods
      .deposit(new anchor.BN(depositAmount.toString()), new anchor.BN(1))
      .accountsStrict({
        user: payer.publicKey,
        config: configKey,
        vault: vaultKey,
        shareMint,
        userUsdc: userUsdcAta.address,
        userShares,
        userPosition: userPosKey,
        treasuryUsdc: treasuryUsdcAta,
        reserve: reserveKey,
        reserveUsdc: reserveUsdcAta,
        tokenProgram: TOKEN_PROGRAM_ID,
        token2022Program: TOKEN_2022_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .remainingAccounts(assetsWithReserve)
      .rpc();

    const bal = await connection.getTokenAccountBalance(userShares);
    sharesMinted = BigInt(bal.value.amount);
    assert.ok(sharesMinted > 0n, "Expected positive shares minted");

    const pos = await program.account.userPosition.fetch(userPosKey);
    assert.ok(pos.highWaterMark.gt(new anchor.BN(0)));
    return `minted ${bal.value.uiAmountString} shares, tx ${sig.slice(0, 10)}...`;
  });

  // 4. REQ-11: Refuse zero-amount deposit on Devnet
  await runTest("4. REQ-11 deposit(0) refused on-chain (ZeroAmount)", async () => {
    await expectError(
      () =>
        program.methods
          .deposit(new anchor.BN(0), new anchor.BN(0))
          .accountsStrict({
            user: payer.publicKey,
            config: configKey,
            vault: vaultKey,
            shareMint,
            userUsdc: userUsdcAta.address,
            userShares,
            userPosition: userPosKey,
            treasuryUsdc: treasuryUsdcAta,
            reserve: reserveKey,
            reserveUsdc: reserveUsdcAta,
            tokenProgram: TOKEN_PROGRAM_ID,
            token2022Program: TOKEN_2022_PROGRAM_ID,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .remainingAccounts(assetsWithReserve)
          .rpc(),
      "ZeroAmount"
    );
  });

  // 5. IX-05: Rebalance guards (InvalidWeights & CooldownActive)
  await runTest("5. IX-05 rebalance guards (InvalidWeights & CooldownActive)", async () => {
    await expectError(
      () =>
        program.methods
          .rebalance([5_000, 3_000, 2_000, 0])
          .accountsStrict({
            creator: payer.publicKey,
            config: configKey,
            vault: vaultKey,
            reserve: reserveKey,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .remainingAccounts(assetsWithReserve)
          .rpc(),
      "InvalidWeights"
    );

    if (configAccount.cooldown.gt(new anchor.BN(0))) {
      await expectError(
        () =>
          program.methods
            .rebalance([2_500, 2_500, 2_500, 2_500])
            .accountsStrict({
              creator: payer.publicKey,
              config: configKey,
              vault: vaultKey,
              reserve: reserveKey,
              tokenProgram: TOKEN_PROGRAM_ID,
            })
            .remainingAccounts(assetsWithReserve)
            .rpc(),
        "CooldownActive"
      );
    }
  });

  // 6. IX-06: Redeem 50% of shares for tendUSDC (cash exit)
  await runTest("6. IX-06 redeem_cash (burn 50% shares -> receive tendUSDC)", async () => {
    const half = sharesMinted / 2n;
    const beforeUsdc = BigInt((await connection.getTokenAccountBalance(userUsdcAta.address)).value.amount);

    const sig = await program.methods
      .redeemCash(new anchor.BN(half.toString()), new anchor.BN(1))
      .accountsStrict({
        user: payer.publicKey,
        config: configKey,
        vault: vaultKey,
        shareMint,
        userShares,
        userPosition: null, // creator/treasury fee-exempt (REQ-53)
        userUsdc: userUsdcAta.address,
        creatorShares: userShares,
        treasuryShares,
        reserve: reserveKey,
        reserveUsdc: reserveUsdcAta,
        tokenProgram: TOKEN_PROGRAM_ID,
        token2022Program: TOKEN_2022_PROGRAM_ID,
      })
      .remainingAccounts(assetsWithReserve)
      .rpc();

    const afterUsdc = BigInt((await connection.getTokenAccountBalance(userUsdcAta.address)).value.amount);
    assert.ok(afterUsdc > beforeUsdc, "Expected tendUSDC payout");
    return `received ${(Number(afterUsdc - beforeUsdc) / 1e6).toFixed(4)} tendUSDC, tx ${sig.slice(0, 10)}...`;
  });

  // 7. IX-07: Redeem remaining 50% of shares for the 4 underlying tokens
  await runTest("7. IX-07 redeem_tokens (burn remaining shares -> receive 4 basket tokens)", async () => {
    const remaining = BigInt((await connection.getTokenAccountBalance(userShares)).value.amount);
    const redeemTokenAccounts = assetMints.flatMap((mint) => [
      { pubkey: mint, isWritable: false, isSigner: false },
      { pubkey: approvedAssetPda(mint), isWritable: false, isSigner: false },
      { pubkey: priceFeedPda(mint), isWritable: false, isSigner: false },
      { pubkey: getAssociatedTokenAddressSync(mint, vaultKey, true), isWritable: true, isSigner: false },
      { pubkey: getAssociatedTokenAddressSync(mint, payer.publicKey), isWritable: true, isSigner: false },
    ]);

    const sig = await program.methods
      .redeemTokens(new anchor.BN(remaining.toString()))
      .accountsStrict({
        user: payer.publicKey,
        config: configKey,
        vault: vaultKey,
        shareMint,
        userShares,
        userPosition: null, // creator/treasury fee-exempt (REQ-53)
        creatorShares: userShares,
        treasuryShares,
        tokenProgram: TOKEN_PROGRAM_ID,
        token2022Program: TOKEN_2022_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .remainingAccounts(redeemTokenAccounts)
      .preInstructions([ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 })])
      .rpc();

    const finalShares = BigInt((await connection.getTokenAccountBalance(userShares)).value.amount);
    assert.equal(finalShares, 0n, "Expected 0 shares remaining");
    return `0 shares left, 4 tokens received, tx ${sig.slice(0, 10)}...`;
  });

  // 8. IX-11: settle_position refuses fee-exempt account on Devnet (REQ-55)
  await runTest("8. IX-11 settle_position refuses exempt creator/treasury (FeeExemptAccount)", async () => {
    const vaultOnlyAccounts = assetMints.flatMap((mint) => [
      { pubkey: approvedAssetPda(mint), isWritable: false, isSigner: false },
      { pubkey: priceFeedPda(mint), isWritable: false, isSigner: false },
      { pubkey: getAssociatedTokenAddressSync(mint, vaultKey, true), isWritable: false, isSigner: false },
    ]);

    await expectError(
      () =>
        program.methods
          .settlePosition()
          .accountsStrict({
            caller: payer.publicKey,
            config: configKey,
            vault: vaultKey,
            shareMint,
            user: payer.publicKey,
            userPosition: userPosKey,
            userShares,
            creator: payer.publicKey,
            treasury,
            creatorShares: userShares,
            treasuryShares,
            token2022Program: TOKEN_2022_PROGRAM_ID,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .remainingAccounts(vaultOnlyAccounts)
          .rpc(),
      "FeeExemptAccount"
    );
  });

  console.log(`\nDevnet Test Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
