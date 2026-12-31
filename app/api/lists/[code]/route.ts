import { MissingDbError } from "@/lib/mongo";
import { cleanList, isSyncCode, readList, saveList } from "@/lib/syncDb";

const MAX_BODY = 256_000;

function failed(err: unknown) {
  if (err instanceof MissingDbError) return Response.json({ error: "missing_db" }, { status: 503 });
  console.error(err);
  return Response.json({ error: "db_failed" }, { status: 502 });
}

// GET /api/lists/<code>  ->  { list: { name, items, chain }, version }
export async function GET(_request: Request, ctx: RouteContext<"/api/lists/[code]">) {
  const { code } = await ctx.params;
  if (!isSyncCode(code)) return Response.json({ error: "not_found" }, { status: 404 });
  try {
    const found = await readList(code);
    return found ? Response.json(found) : Response.json({ error: "not_found" }, { status: 404 });
  } catch (err) {
    return failed(err);
  }
}

// PUT /api/lists/<code>  { list }  ->  { version }   (the newest save wins)
export async function PUT(request: Request, ctx: RouteContext<"/api/lists/[code]">) {
  const { code } = await ctx.params;
  if (!isSyncCode(code)) return Response.json({ error: "not_found" }, { status: 404 });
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
    const version = await saveList(code, list);
    return version === null ? Response.json({ error: "not_found" }, { status: 404 }) : Response.json({ version });
  } catch (err) {
    return failed(err);
  }
}
