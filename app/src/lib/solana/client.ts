import { createClient } from "@solana/kit";
import { solanaRpc } from "@solana/kit-plugin-rpc";
import { walletSigner } from "@solana/kit-plugin-wallet";
import { tendProgram } from "@/generated";

export const DEVNET_RPC_URL =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? "https://api.devnet.solana.com";

/**
 * Single shared Solana Kit client for the Tend web app.
 * - `walletSigner`: SSR-safe Wallet Standard discovery + sets `payer` and `identity` on connect.
 * - `solanaRpc`: Devnet RPC + transaction planner (v0 by default; auto-estimates compute units).
 * - `tendProgram`: Codama-generated Tend accounts, instructions, and PDA helpers.
 */
export const client = createClient()
  .use(walletSigner({ chain: "solana:devnet" }))
  .use(
    solanaRpc({
      rpcUrl: DEVNET_RPC_URL,
      // Use version 0 so all current Wallet Standard browser wallets (Phantom, Backpack, Solflare) can sign.
      transactionConfig: { version: 0 },
    }),
  )
  .use(tendProgram());

export type AppClient = typeof client;
