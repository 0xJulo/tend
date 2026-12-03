import { getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { createClient, loadKeypair, readDevnetConfig } from "./lib.js";

/**
 * Devnet Test-USDC Faucet CLI.
 * Usage: npm run faucet -- <RECIPIENT_WALLET> [AMOUNT_USDC]
 * Default amount: 1,000 Test USDC.
 */
async function main() {
  const recipientArg = process.argv[2];
  if (!recipientArg) {
    console.error("Usage: npm run faucet -- <WALLET_ADDRESS> [AMOUNT_USDC]");
    process.exit(1);
  }

  const recipient = new PublicKey(recipientArg);
  const amountUsdc = Number(process.argv[3] ?? "1000");
  if (!Number.isFinite(amountUsdc) || amountUsdc <= 0) {
    console.error("Amount must be a positive number (e.g. 1000).");
    process.exit(1);
  }

  const cfg = readDevnetConfig();
  if (!cfg) {
    console.error("Missing scripts/devnet-config.json — run `npm run seed` first.");
    process.exit(1);
  }

  const admin = loadKeypair();
  const { connection } = createClient(admin);
  const usdcMint = new PublicKey(cfg.usdcMint);
  const baseUnits = BigInt(Math.round(amountUsdc * 1_000_000));

  // Create recipient's Test USDC ATA if it doesn't exist yet, then mint Test USDC.
  const ata = await getOrCreateAssociatedTokenAccount(connection, admin, usdcMint, recipient);
  const sig = await mintTo(connection, admin, usdcMint, ata.address, admin, baseUnits);

  console.log(`Minted ${amountUsdc.toLocaleString()} Test USDC to ${recipient.toBase58()}`);
  console.log("  ATA:", ata.address.toBase58());
  console.log("  Tx: ", `https://explorer.solana.com/tx/${sig}?cluster=devnet`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
