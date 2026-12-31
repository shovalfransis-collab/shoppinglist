// Server-only: lists shared between devices, kept in the database shoppinglist_app (the only
// database the app may write to). A list is found by its sync code, a random secret: anyone with
// the code (or the link that holds it) can read and change that list, and nothing else.

import { randomBytes } from "node:crypto";
import type { Collection } from "mongodb";
import { CHAIN_IDS, type ChainId } from "./chains";
import { getClient, PRICE_DB, SYNC_DB } from "./mongo";
import { MAX_LIST_NAME, MAX_QUANTITY, type Item, type ProductLink } from "./storage";

export const MAX_ITEMS = 500;
const CODE = /^[A-Za-z0-9_-]{22}$/;

export type SyncedList = { name: string; items: Item[]; chain: ChainId | null };
type ListDoc = SyncedList & { _id: string; version: number; updatedAt: Date };

export function isSyncCode(value: unknown): value is string {
  return typeof value === "string" && CODE.test(value);
}

async function lists(): Promise<Collection<ListDoc>> {
  return (await getClient()).db(SYNC_DB()).collection<ListDoc>("lists");
}

const isChain = (v: unknown): v is ChainId => typeof v === "string" && (CHAIN_IDS as readonly string[]).includes(v);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);

function cleanLink(v: unknown): ProductLink | undefined {
  const o = v as Record<string, unknown> | null;
  const barcode = str(o?.barcode, 14);
  const productName = str(o?.productName, 80);
  return barcode && /^\d{8,14}$/.test(barcode) && productName ? { barcode, productName } : undefined;
}

// Keep only the fields the app knows, with sane sizes: the body comes from the internet.
export function cleanList(raw: unknown): SyncedList | null {
  const o = raw as Record<string, unknown> | null;
  const name = str(o?.name, MAX_LIST_NAME)?.trim();
  if (!name || !Array.isArray(o?.items)) return null;
  const items: Item[] = [];
  for (const r of (o.items as unknown[]).slice(0, MAX_ITEMS)) {
    const i = r as Record<string, unknown> | null;
    const id = str(i?.id, 64);
    const itemName = str(i?.name, 80)?.trim();
    if (!id || !itemName) continue;
    const item: Item = {
      id,
      name: itemName,
      category: str(i?.category, 40) ?? null,
      done: i?.done === true,
      quantity: typeof i?.quantity === "number" ? Math.min(MAX_QUANTITY, Math.max(1, Math.round(i.quantity))) : 1,
    };
    const link = cleanLink(i);
    if (link) {
      item.barcode = link.barcode;
      item.productName = link.productName;
    }
    const alternates: Partial<Record<ChainId, ProductLink>> = {};
    for (const c of CHAIN_IDS) {
      const alt = cleanLink((i?.alternates as Record<string, unknown> | undefined)?.[c]);
      if (alt) alternates[c] = alt;
    }
    if (Object.keys(alternates).length > 0) item.alternates = alternates;
    items.push(item);
  }
  return { name, items, chain: isChain(o?.chain) ? o.chain : null };
}

export async function createList(list: SyncedList): Promise<{ code: string; version: number }> {
  const code = randomBytes(16).toString("base64url"); // 22 characters, 128 random bits
  await (await lists()).insertOne({ _id: code, ...list, version: 1, updatedAt: new Date() });
  return { code, version: 1 };
}

export async function readList(code: string): Promise<{ list: SyncedList; version: number } | null> {
  const doc = await (await lists()).findOne({ _id: code });
  if (!doc) return null;
  return { list: { name: doc.name, items: doc.items, chain: doc.chain ?? null }, version: doc.version };
}

// The newest save wins. The version goes up by one on every save so other devices see a change.
export async function saveList(code: string, list: SyncedList): Promise<number | null> {
  const doc = await (await lists()).findOneAndUpdate(
    { _id: code },
    { $set: { ...list, updatedAt: new Date() }, $inc: { version: 1 } },
    { returnDocument: "after", projection: { version: 1 } },
  );
  return doc?.version ?? null;
}

// For the health check: can the app write to its own database, and is the price database still
// read-only for it? The price check deletes with a filter that matches nothing, so even if the
// access were wrong it would change nothing.
export async function checkAccess(): Promise<{ syncWrite: boolean; pricesReadOnly: boolean }> {
  const client = await getClient();
  let syncWrite = false;
  try {
    const health = client.db(SYNC_DB()).collection<{ _id: string; at: Date }>("health");
    await health.updateOne({ _id: "check" }, { $set: { at: new Date() } }, { upsert: true });
    syncWrite = true;
  } catch {
    syncWrite = false;
  }
  let pricesReadOnly = false;
  try {
    await client.db(PRICE_DB()).collection("prices").deleteMany({ barcode: "__write_check__", chain: "__none__" });
  } catch (err) {
    pricesReadOnly = (err as { codeName?: string }).codeName === "Unauthorized" || (err as { code?: number }).code === 13;
  }
  return { syncWrite, pricesReadOnly };
}
