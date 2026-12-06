import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import type { Tend } from "../idl/tend.js";
import idl from "../idl/tend.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DEVNET_RPC =
  process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";

export const PROGRAM_ID = new PublicKey(idl.address);

export const CONFIG_PATH = path.join(__dirname, "devnet-config.json");

export interface DevnetAssetConfig {
  symbol: string;
  name: string;
  category?: string;
  mint: string;
  decimals: number;
  initialPriceUsdc: number;
  priceFeed: string;
  approvedAsset: string;
}

export interface DevnetVaultConfig {
  vaultId: number;
  name: string;
  creator: string;
  vault: string;
  shareMint: string;
  weightsBps: number[];
}

export interface DevnetConfig {
  cluster: "devnet";
  programId: string;
  admin: string;
  treasury: string;
  config: string;
  reserve: string;
  usdcMint: string;
  assets: DevnetAssetConfig[];
  vaults: DevnetVaultConfig[];
}

/** Load the admin/keeper keypair from SOLANA_KEYPAIR (JSON array env) or ~/.config/solana/id.json. */
export function loadKeypair(): Keypair {
  if (process.env.SOLANA_KEYPAIR) {
    const secret = Uint8Array.from(JSON.parse(process.env.SOLANA_KEYPAIR));
    return Keypair.fromSecretKey(secret);
  }
  const keypairPath =
    process.env.SOLANA_KEYPAIR_PATH ??
    path.join(os.homedir(), ".config", "solana", "id.json");
  const raw = fs.readFileSync(keypairPath, "utf8");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
}

/** Connect to Solana Devnet and build a typed Anchor Program<Tend> client. */
export function createClient(payer: Keypair): {
  connection: Connection;
  provider: anchor.AnchorProvider;
  program: anchor.Program<Tend>;
} {
  const connection = new Connection(DEVNET_RPC, "confirmed");
  const wallet = new anchor.Wallet(payer);
  const provider = new anchor.AnchorProvider(connection, wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  const program = new anchor.Program<Tend>(idl as unknown as Tend, provider);
  return { connection, provider, program };
}

// --- PDA Derivation Helpers (exact mirror of programs/tend/src/constants.rs) ---

export function configPda(): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("config")], PROGRAM_ID)[0];
}

export function reservePda(): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("reserve")], PROGRAM_ID)[0];
}

export function approvedAssetPda(mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("asset"), mint.toBuffer()],
    PROGRAM_ID
  )[0];
}

export function priceFeedPda(mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("price"), mint.toBuffer()],
    PROGRAM_ID
  )[0];
}

export function vaultPda(creator: PublicKey, vaultId: number): PublicKey {
  const idBuf = Buffer.alloc(8);
  idBuf.writeBigUInt64LE(BigInt(vaultId));
  return PublicKey.findProgramAddressSync(
    [Buffer.from("vault"), creator.toBuffer(), idBuf],
    PROGRAM_ID
  )[0];
}

export function shareMintPda(vault: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("shares"), vault.toBuffer()],
    PROGRAM_ID
  )[0];
}

export function userPositionPda(vault: PublicKey, user: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("position"), vault.toBuffer(), user.toBuffer()],
    PROGRAM_ID
  )[0];
}

/** Read scripts/devnet-config.json if it exists. */
export function readDevnetConfig(): DevnetConfig | null {
  if (!fs.existsSync(CONFIG_PATH)) return null;
  return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")) as DevnetConfig;
}

/** Save public devnet addresses to scripts/devnet-config.json (never stores private keys). */
export function writeDevnetConfig(cfg: DevnetConfig): void {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2) + "\n", "utf8");
}
