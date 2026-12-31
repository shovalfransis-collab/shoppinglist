import { MissingDbError } from "@/lib/mongo";
import { checkAccess } from "@/lib/syncDb";

// GET /api/lists/health  ->  { syncWrite, pricesReadOnly }
// Checks the database access: the app can save lists, and still cannot change prices.
export async function GET() {
  try {
    return Response.json(await checkAccess());
  } catch (err) {
    if (err instanceof MissingDbError) return Response.json({ error: "missing_db" }, { status: 503 });
    console.error(err);
    return Response.json({ error: "db_failed" }, { status: 502 });
  }
}
