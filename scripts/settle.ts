import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import {
  approvedAssetPda,
  configPda,
  createClient,
  loadKeypair,
  priceFeedPda,
} from "./lib.js";

const EPOCH_SECONDS = 604_800; // 7 days; ticks up every Thursday 00:00:00 UTC

/**
 * Permissionless Thursday Payday Keeper.
 * Scans all active UserPosition PDAs on devnet and settles any that have crossed
 * a Thursday 00:00 UTC epoch boundary.
 *
 * Usage: npm run settle
 */
async function main() {
  const caller = loadKeypair();
  const { connection, program } = createClient(caller);
  const configKey = configPda();
  const config = await program.account.config.fetch(configKey);

  // Read live on-chain Solana cluster clock (or fallback to local UTC time).
  const slot = await connection.getSlot("confirmed");
  const blockTime = (await connection.getBlockTime(slot)) ?? Math.floor(Date.now() / 1000);
  const currentEpoch = Math.floor(blockTime / EPOCH_SECONDS);

  console.log("Tend Thursday Payday Keeper");
  console.log("  Caller:       ", caller.publicKey.toBase58());
  console.log("  Current Epoch:", currentEpoch);

  const positions = await program.account.userPosition.all();
  console.log(`  Found ${positions.length} UserPosition account(s)\n`);

  // Cache fetched Vault accounts so we only fetch each vault once.
  const vaultCache = new Map<string, Awaited<ReturnType<typeof program.account.vault.fetch>>>();

  let settled = 0;
  let skipped = 0;
  let failed = 0;

  for (const { publicKey: positionKey, account: pos } of positions) {
    const vaultKey = pos.vault;
    const userKey = pos.user;
    const vaultKeyStr = vaultKey.toBase58();

    let vault = vaultCache.get(vaultKeyStr);
    if (!vault) {
      vault = await program.account.vault.fetch(vaultKey);
      vaultCache.set(vaultKeyStr, vault);
    }

    // Skip fee-exempt accounts (creator or treasury, REQ-55).
    if (userKey.equals(vault.authority) || userKey.equals(config.treasury)) {
      console.log(`  [skip] ${userKey.toBase58()} (exempt: creator/treasury)`);
      skipped++;
      continue;
    }

    // Skip if already settled in the current Thursday epoch (REQ-55).
    const lastSettled = pos.lastSettledEpoch.toNumber();
    if (currentEpoch <= lastSettled) {
      console.log(`  [skip] ${userKey.toBase58()} (already settled epoch ${lastSettled})`);
      skipped++;
      continue;
    }

    // Skip if investor currently holds 0 shares (REQ-55).
    const userShares = getAssociatedTokenAddressSync(
      vault.shareMint,
      userKey,
      false,
      TOKEN_2022_PROGRAM_ID
    );
    const balInfo = await connection.getTokenAccountBalance(userShares).catch(() => null);
    if (!balInfo || BigInt(balInfo.value.amount) === 0n) {
      console.log(`  [skip] ${userKey.toBase58()} (0 share balance)`);
      skipped++;
      continue;
    }

    const creatorShares = getAssociatedTokenAddressSync(
      vault.shareMint,
      vault.authority,
      false,
      TOKEN_2022_PROGRAM_ID
    );
    const treasuryShares = getAssociatedTokenAddressSync(
      vault.shareMint,
      config.treasury,
      false,
      TOKEN_2022_PROGRAM_ID
    );

    const remainingAccounts = vault.assets.flatMap((aw) => [
      { pubkey: approvedAssetPda(aw.mint), isWritable: false, isSigner: false },
      { pubkey: priceFeedPda(aw.mint), isWritable: false, isSigner: false },
      {
        pubkey: getAssociatedTokenAddressSync(aw.mint, vaultKey, true),
        isWritable: false,
        isSigner: false,
      },
    ]);

    try {
      const sig = await program.methods
        .settlePosition()
        .accountsStrict({
          caller: caller.publicKey,
          config: configKey,
          vault: vaultKey,
          shareMint: vault.shareMint,
          user: userKey,
          userPosition: positionKey,
          userShares,
          creator: vault.authority,
          treasury: config.treasury,
          creatorShares,
          treasuryShares,
          token2022Program: TOKEN_2022_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .remainingAccounts(remainingAccounts)
        .rpc();
      console.log(`  [settled] ${userKey.toBase58()} -> ${sig}`);
      settled++;
    } catch (err) {
      console.error(`  [failed]  ${userKey.toBase58()}:`, err);
      failed++;
    }
  }

  console.log(`\nSummary: ${settled} settled, ${skipped} skipped, ${failed} failed.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
