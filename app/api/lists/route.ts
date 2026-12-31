import { MissingDbError } from "@/lib/mongo";
import { cleanList, createList } from "@/lib/syncDb";

const MAX_BODY = 256_000;

// POST /api/lists  { list: { name, items, chain } }  ->  { code, version }
// Turns on sync for a list: stores it under a new random code that the devices share.
export async function POST(request: Request) {
  const text = await request.text();
  if (text.length > MAX_BODY) return Response.json({ error: "bad_request" }, { status: 413 });
  let list;
  try {
    list = cleanList((JSON.parse(text) as { list?: unknown }).list);
  } catch {
    list = null;
  }
  if (!list) return Response.json({ error: "bad_request" }, { status: 400 });
  try {
    return Response.json(await createList(list));
  } catch (err) {
    if (err instanceof MissingDbError) return Response.json({ error: "missing_db" }, { status: 503 });
    console.error(err);
    return Response.json({ error: "db_failed" }, { status: 502 });
  }
}
