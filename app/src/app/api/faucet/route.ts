import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextResponse } from "next/server";
import {
  address,
  assertIsAddress,
  createClient,
  createKeyPairSignerFromBytes,
  type KeyPairSigner,
} from "@solana/kit";
import { solanaRpc } from "@solana/kit-plugin-rpc";
import {
  getCreateAssociatedTokenIdempotentInstructionAsync,
  getMintToInstruction,
} from "@solana-program/token";
import { findSplAta } from "@/lib/solana/atas";
import { DEVNET_USDC_MINT } from "@/lib/metadata/devnet";

const FAUCET_AMOUNT_USDC = 1_000;
const FAUCET_AMOUNT_BASE = BigInt(FAUCET_AMOUNT_USDC) * 1_000_000n;
const COOLDOWN_MS = 60_000;

// Lightweight in-memory per-wallet rate limit (devnet safety guard)
const lastClaimByWallet = new Map<string, number>();

async function loadFaucetAuthority(): Promise<KeyPairSigner> {
  const inlineSecret = process.env.FAUCET_AUTHORITY_SECRET?.trim();
  if (inlineSecret) {
    const parsed = JSON.parse(inlineSecret) as number[];
    return createKeyPairSignerFromBytes(new Uint8Array(parsed));
  }

  const keypairPath = process.env.FAUCET_KEYPAIR_PATH?.trim();
  if (keypairPath) {
    const resolved = keypairPath.startsWith("~/")
      ? path.join(os.homedir(), keypairPath.slice(2))
      : path.resolve(keypairPath);
    const raw = JSON.parse(readFileSync(resolved, "utf8")) as number[];
    return createKeyPairSignerFromBytes(new Uint8Array(raw));
  }

  throw new Error(
    "Faucet not configured: set FAUCET_KEYPAIR_PATH (local) or FAUCET_AUTHORITY_SECRET (hosted) in app/.env.local",
  );
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as {
      wallet?: unknown;
    } | null;
    const rawWallet = typeof body?.wallet === "string" ? body.wallet.trim() : "";

    try {
      assertIsAddress(rawWallet);
    } catch {
      return NextResponse.json(
        { error: "Please provide a valid Solana wallet address." },
        { status: 400 },
      );
    }

    const now = Date.now();
    const lastClaim = lastClaimByWallet.get(rawWallet) ?? 0;
    const elapsed = now - lastClaim;
    if (elapsed < COOLDOWN_MS) {
      const waitSec = Math.ceil((COOLDOWN_MS - elapsed) / 1000);
      return NextResponse.json(
        { error: `Faucet cooldown active — try again in ${waitSec}s.` },
        { status: 429 },
      );
    }

    const authority = await loadFaucetAuthority();
    const recipient = address(rawWallet);
    const rpcUrl =
      process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? "https://api.devnet.solana.com";

    const serverClient = createClient()
      .use((c) => ({ ...c, payer: authority }))
      .use(solanaRpc({ rpcUrl }));

    const recipientAta = await findSplAta(recipient, DEVNET_USDC_MINT);

    const createAtaIx = await getCreateAssociatedTokenIdempotentInstructionAsync(
      {
        payer: authority,
        ata: recipientAta,
        owner: recipient,
        mint: DEVNET_USDC_MINT,
      },
    );

    const mintIx = getMintToInstruction({
      mint: DEVNET_USDC_MINT,
      token: recipientAta,
      mintAuthority: authority,
      amount: FAUCET_AMOUNT_BASE,
    });

    const result = await serverClient.sendTransaction([createAtaIx, mintIx]);
    lastClaimByWallet.set(rawWallet, now);

    return NextResponse.json({
      signature: result.context.signature,
      amountUsdc: FAUCET_AMOUNT_USDC,
      ata: recipientAta,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to mint Devnet Test USDC.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
