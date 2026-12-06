import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { address, createSolanaRpc, isAddress } from "@solana/kit";
import { TEND_PROGRAM_ADDRESS } from "@/generated";

export interface VaultAlertRecord {
  message: string;
  timestampSec: number;
  txSignature?: string;
}

export interface VaultRemixSource {
  address: string;
  name: string;
}

export interface VaultActivityItem {
  type: "create" | "deposit" | "redeem" | "rebalance" | "remix";
  summary: string;
  actor?: string;
  txSignature?: string;
  timestampSec: number;
}

export interface VaultMetaRecord {
  name: string;
  thesis?: string;
  remixedFrom?: VaultRemixSource;
  lastAlert?: VaultAlertRecord;
  activity?: VaultActivityItem[];
}

export type VaultMetaStore = Record<string, VaultMetaRecord>;

const STORE_PATH = path.join(process.cwd(), ".tend-vault-meta.json");
const DEVNET_RPC_URL =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? "https://api.devnet.solana.com";

// In-memory fallback when running on a read-only serverless filesystem.
let memoryStore: VaultMetaStore = {};

function readStore(): VaultMetaStore {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, "utf8");
      const parsed = JSON.parse(raw) as VaultMetaStore;
      memoryStore = parsed;
      return parsed;
    }
  } catch {
    // Fall back to in-memory copy
  }
  return memoryStore;
}

function writeStore(next: VaultMetaStore): void {
  memoryStore = next;
  try {
    fs.writeFileSync(STORE_PATH, JSON.stringify(next, null, 2) + "\n", "utf8");
  } catch {
    // Read-only deployment filesystem — keep in memory
  }
}

export async function GET() {
  return NextResponse.json({ vaults: readStore() });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as {
      vaultAddress?: unknown;
      name?: unknown;
      thesis?: unknown;
      remixedFrom?: { address?: unknown; name?: unknown } | null;
      alert?: { message?: unknown; txSignature?: unknown } | null;
      activity?: {
        type?: unknown;
        summary?: unknown;
        actor?: unknown;
        txSignature?: unknown;
      } | null;
    } | null;

    const vaultAddress =
      typeof body?.vaultAddress === "string" ? body.vaultAddress.trim() : "";

    if (!vaultAddress || !isAddress(vaultAddress)) {
      return NextResponse.json(
        { error: "Valid Solana vault address is required." },
        { status: 400 },
      );
    }

    // Verify the vault PDA actually exists and is owned by the Tend program on Devnet.
    const rpc = createSolanaRpc(DEVNET_RPC_URL);
    const info = await rpc
      .getAccountInfo(address(vaultAddress), { encoding: "base64" })
      .send();

    if (!info.value || info.value.owner !== TEND_PROGRAM_ADDRESS) {
      return NextResponse.json(
        { error: "Vault account was not found on Tend Devnet." },
        { status: 404 },
      );
    }

    const store = readStore();
    const existing = store[vaultAddress];

    const cleanName =
      typeof body?.name === "string" ? body.name.trim().slice(0, 32) : "";
    const resolvedName = cleanName || existing?.name || "";

    const cleanThesis =
      typeof body?.thesis === "string" ? body.thesis.trim().slice(0, 240) : "";
    const resolvedThesis = cleanThesis || existing?.thesis;

    let resolvedRemixedFrom = existing?.remixedFrom;
    if (
      body?.remixedFrom &&
      typeof body.remixedFrom.address === "string" &&
      isAddress(body.remixedFrom.address)
    ) {
      resolvedRemixedFrom = {
        address: body.remixedFrom.address,
        name:
          typeof body.remixedFrom.name === "string" &&
          body.remixedFrom.name.trim()
            ? body.remixedFrom.name.trim().slice(0, 32)
            : "Parent Vault",
      };
    }

    let nextAlert = existing?.lastAlert;
    if (body?.alert && typeof body.alert.message === "string") {
      const cleanMessage = body.alert.message.trim().slice(0, 180);
      if (cleanMessage) {
        nextAlert = {
          message: cleanMessage,
          timestampSec: Math.floor(Date.now() / 1000),
          txSignature:
            typeof body.alert.txSignature === "string"
              ? body.alert.txSignature.trim().slice(0, 120)
              : undefined,
        };
      }
    }

    const validTypes = new Set([
      "create",
      "deposit",
      "redeem",
      "rebalance",
      "remix",
    ]);
    let nextActivity = existing?.activity ?? [];
    if (
      body?.activity &&
      typeof body.activity.type === "string" &&
      validTypes.has(body.activity.type) &&
      typeof body.activity.summary === "string" &&
      body.activity.summary.trim()
    ) {
      const entry: VaultActivityItem = {
        type: body.activity.type as VaultActivityItem["type"],
        summary: body.activity.summary.trim().slice(0, 140),
        actor:
          typeof body.activity.actor === "string"
            ? body.activity.actor.trim().slice(0, 48)
            : undefined,
        txSignature:
          typeof body.activity.txSignature === "string"
            ? body.activity.txSignature.trim().slice(0, 120)
            : undefined,
        timestampSec: Math.floor(Date.now() / 1000),
      };
      // Deduplicate by txSignature if provided and keep newest 20 items
      const deduped = entry.txSignature
        ? nextActivity.filter((item) => item.txSignature !== entry.txSignature)
        : nextActivity;
      nextActivity = [entry, ...deduped].slice(0, 20);
    }

    if (!resolvedName && !resolvedThesis && !nextAlert && nextActivity.length === 0) {
      return NextResponse.json(
        { error: "Provide metadata, alert, or activity to save." },
        { status: 400 },
      );
    }

    const updated: VaultMetaRecord = {
      name: resolvedName,
      ...(resolvedThesis ? { thesis: resolvedThesis } : {}),
      ...(resolvedRemixedFrom ? { remixedFrom: resolvedRemixedFrom } : {}),
      ...(nextAlert ? { lastAlert: nextAlert } : {}),
      ...(nextActivity.length > 0 ? { activity: nextActivity } : {}),
    };

    const nextStore: VaultMetaStore = {
      ...store,
      [vaultAddress]: updated,
    };
    writeStore(nextStore);

    return NextResponse.json({
      vaultAddress,
      record: updated,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to save vault metadata.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
