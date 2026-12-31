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

const HEBREW = /[\u0590-\u05FF]/;

// Hebrew singular and plural differ at the end of the word ("עגבניות" in a list, "עגבניה" in the
// price file; "תפוחי אדמה" vs "תפוח אדמה"). Searching for the stem finds both forms.
export function stem(word: string): string {
  if (!HEBREW.test(word) || word.length < 4) return word;
  if (word.endsWith("ות") || word.endsWith("ים")) return word.slice(0, -2);
  if (word.endsWith("ה") || word.endsWith("י")) return word.slice(0, -1);
  return word;
}

// The whole-word forms of a search word that count as "the same word" when ranking.
function wordForms(word: string): Set<string> {
  const s = stem(word);
  return new Set([word, s, `${s}ה`, `${s}ות`, `${s}ים`]);
}

// Ranking: names that start with the searched word (in any of its forms) first, then names with
// nothing beyond the searched words (plain "עגבניה" before canned tomatoes), then products sold at
// more chains (comparable), then by name.
export function rankHits(hits: ProductHit[], words: string[]): ProductHit[] {
  const firstForms = wordForms(words[0]);
  const queryForms = words.map(wordForms);
  const nameWords = (h: ProductHit) => normalizeQuery(h.name).split(" ");
  const startsWith = (h: ProductHit) => (firstForms.has(nameWords(h)[0]) ? 1 : 0);
  const plain = (h: ProductHit) =>
    nameWords(h).every((w) => queryForms.some((forms) => forms.has(w)) || /^[\d%.,]+$/.test(w)) ? 1 : 0;
  const key = (h: ProductHit) => [startsWith(h), plain(h), Object.keys(h.prices).length];
  return hits.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return kb[i] - ka[i];
    return a.name.localeCompare(b.name, "he");
  });
}

// Join products whose names are exactly the same but that no chain sells both of (loose produce:
// each chain gives "מלפפון" its own in-store code). The joined hit keeps each chain's barcode.
export function joinSameName(hits: ProductHit[]): ProductHit[] {
  const out: ProductHit[] = [];
  const byName = new Map<string, ProductHit>();
  for (const hit of hits) {
    const name = normalizeQuery(hit.name);
    const other = byName.get(name);
    const overlap = other && Object.keys(hit.prices).some((c) => c in other.prices);
    if (other && !overlap) {
      other.barcodes ??= Object.fromEntries(Object.keys(other.prices).map((c) => [c, other.barcode]));
      for (const c of Object.keys(hit.prices) as ChainId[]) {
        other.prices[c] = hit.prices[c];
        other.barcodes[c] = hit.barcode;
      }
      continue;
    }
    if (!other) byName.set(name, hit);
    out.push(hit);
  }
  return out;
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
        $and: words.map((w) => ({ name: { $regex: wordPattern(stem(w)), $options: "i" } })),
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
  return rankHits(joinSameName([...byBarcode.values()]), words)
    .filter((h) => chain === null || h.prices[chain] !== undefined)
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
