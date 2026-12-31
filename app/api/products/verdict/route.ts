import { CHAIN_IDS } from "@/lib/chains";
import { compareBasket, MissingDbError, type BasketItem } from "@/lib/priceDb";

const MAX_ITEMS = 100;

// POST /api/products/verdict  { items: [{ barcode, quantity, alternates?: { <chain>: barcode } }] }  ->  { chains: ChainVerdict[] }
// Total per chain at its reference branch, the items it doesn't have, and how fresh its data is.
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  const raw = (body as { items?: unknown }).items;
  const isBarcode = (v: unknown): v is string => typeof v === "string" && /^\d{8,14}$/.test(v);
  const items: BasketItem[] = Array.isArray(raw)
    ? raw
        .filter((v) => isBarcode(v?.barcode) && Number.isFinite(v?.quantity))
        .map((v) => {
          const alternates: BasketItem["alternates"] = {};
          for (const chain of CHAIN_IDS) {
            const alt = v.alternates?.[chain];
            if (isBarcode(alt)) alternates[chain] = alt;
          }
          return { barcode: v.barcode, quantity: Math.min(99, Math.max(1, Math.round(v.quantity))), alternates };
        })
        .slice(0, MAX_ITEMS)
    : [];
  if (items.length === 0) return Response.json({ error: "bad_request" }, { status: 400 });
  try {
    return Response.json({ chains: await compareBasket(items) });
  } catch (err) {
    if (err instanceof MissingDbError) return Response.json({ error: "missing_db" }, { status: 503 });
    console.error(err);
    return Response.json({ error: "db_failed" }, { status: 502 });
  }
}
