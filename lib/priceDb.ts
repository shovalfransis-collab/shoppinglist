// Server-only: reads the prices that the nightly scan (repo price-portal-test) stores in
// MongoDB. Never import this from a client component: it reads the secret MONGODB_URI.
// The app only READS prices; it never scrapes or writes them.

import { MongoClient, type Db } from "mongodb";
import { CHAINS, STALE_AFTER_DAYS, type ChainId, type ChainVerdict, type ProductHit } from "./chains";

export class MissingDbError extends Error {
  constructor() {
    super("MONGODB_URI is not set");
  }
}

// One client per server instance, reused across requests (and across hot reloads in dev).
const globalForMongo = globalThis as unknown as { mongoClient?: Promise<MongoClient> };

async function getDb(): Promise<Db> {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) throw new MissingDbError();
  // A failed connection (wrong password, network) must not stay cached, or every later request
  // on this server instance would fail too: forget it so the next request tries again.
  globalForMongo.mongoClient ??= new MongoClient(uri, { serverSelectionTimeoutMS: 10000 })
    .connect()
    .catch((err) => {
      globalForMongo.mongoClient = undefined;
      throw err;
    });
  const client = await globalForMongo.mongoClient;
  return client.db(process.env.MONGODB_DB || "price_portal");
}

// Only the reference branch of each chain counts (other branches' rows are not comparable).
const REFERENCE = CHAINS.map((c) => ({ chain: c.id, store_id: c.branch }));

type PriceDoc = { barcode: string; chain: ChainId; name?: string; price: number };

// "קוטג'" and "קוטג" should find the same products: drop quote and geresh variants.
export function normalizeQuery(text: string): string {
  return text.replace(/["'`׳״’‘“”]/g, "").replace(/\s+/g, " ").trim();
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Words may appear in any order, and the stored name may contain the quote marks we dropped,
// so each word becomes a pattern that allows an optional quote mark between letters.
function wordPattern(word: string): string {
  return [...word].map(escapeRegex).join(`["'׳״]?`);
}

export async function searchProducts(query: string, chain: ChainId | null, limit = 20): Promise<ProductHit[]> {
  const words = normalizeQuery(query).split(" ").filter(Boolean).slice(0, 5);
  if (words.length === 0) return [];
  const db = await getDb();
  const docs = await db
    .collection<PriceDoc>("prices")
    .find(
      {
        $or: REFERENCE,
        $and: words.map((w) => ({ name: { $regex: wordPattern(w), $options: "i" } })),
      },
      { projection: { _id: 0, barcode: 1, chain: 1, name: 1, price: 1 } },
    )
    .limit(1500)
    .toArray();

  const byBarcode = new Map<string, ProductHit>();
  for (const d of docs) {
    const hit = byBarcode.get(d.barcode) ?? { barcode: d.barcode, name: d.name ?? d.barcode, prices: {} };
    hit.prices[d.chain] = d.price;
    // Prefer the longest name: chains cut names at about 20 characters, some keep the size.
    if ((d.name ?? "").length > hit.name.length) hit.name = d.name!;
    byBarcode.set(d.barcode, hit);
  }
  // "חלב" should list milk before "שוקולד חלב": names that start with the first word come first.
  const first = new RegExp(`^${wordPattern(words[0])}`, "i");
  const startsWith = (h: ProductHit) => (first.test(normalizeQuery(h.name)) ? 1 : 0);
  return [...byBarcode.values()]
    .filter((h) => chain === null || h.prices[chain] !== undefined)
    // Then products sold at more chains (they can be compared), then by name.
    .sort(
      (a, b) =>
        startsWith(b) - startsWith(a) ||
        Object.keys(b.prices).length - Object.keys(a.prices).length ||
        a.name.localeCompare(b.name, "he"),
    )
    .slice(0, limit);
}

export type BasketItem = { barcode: string; quantity: number; alternates?: Partial<Record<ChainId, string>> };

export async function compareBasket(items: BasketItem[]): Promise<ChainVerdict[]> {
  const db = await getDb();
  const barcodes = [...new Set(items.flatMap((i) => [i.barcode, ...Object.values(i.alternates ?? {})]))];
  const docs = await db
    .collection<PriceDoc>("prices")
    .find({ $or: REFERENCE, barcode: { $in: barcodes } }, { projection: { _id: 0, barcode: 1, chain: 1, price: 1 } })
    .toArray();
  const statuses = await db
    .collection<{ _id: string; file_date?: Date | null }>("chain_status")
    .find({}, { projection: { file_date: 1 } })
    .toArray();
  const fileDates = new Map(statuses.map((s) => [s._id, s.file_date ?? null]));
  const staleBefore = Date.now() - STALE_AFTER_DAYS * 24 * 60 * 60 * 1000;

  return CHAINS.map(({ id }) => {
    const prices = new Map(docs.filter((d) => d.chain === id).map((d) => [d.barcode, d.price]));
    let total = 0;
    const missing: number[] = [];
    items.forEach((item, index) => {
      // A replacement picked for this chain wins; otherwise the item's own product.
      const price = prices.get(item.alternates?.[id] ?? item.barcode);
      if (price === undefined) missing.push(index);
      else total += price * item.quantity;
    });
    const fileDate = fileDates.get(id) ?? null;
    return {
      chain: id,
      total: Math.round(total * 100) / 100,
      found: items.length - missing.length,
      missing,
      fileDate: fileDate ? fileDate.toISOString() : null,
      stale: !fileDate || fileDate.getTime() < staleBefore,
    };
  });
}
