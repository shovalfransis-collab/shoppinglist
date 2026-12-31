import { type NextRequest } from "next/server";
import { isChainId } from "@/lib/chains";
import { MissingDbError, searchProducts } from "@/lib/priceDb";

const MIN_QUERY = 2;
const MAX_QUERY = 40;

// GET /api/products/search?q=קוטג&chain=all  ->  { products: ProductHit[] }
// Hebrew names only for now (that's what the chains publish). chain = all | shufersal | rami-levy | osher-ad.
// Errors are { error: <code> } (bad_request | missing_db | db_failed); the client translates them.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const q = (params.get("q") ?? "").trim().slice(0, MAX_QUERY);
  const chainParam = params.get("chain");
  const chain = isChainId(chainParam) ? chainParam : null;
  if (q.length < MIN_QUERY) {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  try {
    return Response.json({ products: await searchProducts(q, chain) });
  } catch (err) {
    if (err instanceof MissingDbError) return Response.json({ error: "missing_db" }, { status: 503 });
    console.error(err);
    return Response.json({ error: "db_failed" }, { status: 502 });
  }
}
