// Integration test for list sync, run in CI against an empty MongoDB service container:
//   MONGODB_URI=mongodb://localhost:27017 npx tsx tests/sync.test.mts
import assert from "node:assert/strict";

process.env.MONGODB_DB = "price_portal_ci";
process.env.MONGODB_SYNC_DB = "shoppinglist_app_ci";

const lists = await import("../app/api/lists/route.ts");
const one = await import("../app/api/lists/[code]/route.ts");
const health = await import("../app/api/lists/health/route.ts");

const ctx = (code: string) => ({ params: Promise.resolve({ code }) }) as never;
const json = (body: unknown) => JSON.stringify(body);

// Create
const list = {
  name: "Weekly",
  chain: "osher-ad",
  items: [
    { id: "a", name: "חלב", category: "dairy", done: false, quantity: 2, barcode: "7290102398065", productName: "חלב 3%",
      alternates: { "rami-levy": { barcode: "7290004127329", productName: "x" }, "bad-chain": { barcode: "1", productName: "y" } } },
    { id: "b", name: "לחם", category: null, done: true, quantity: 500, extra: "dropped" },
    { name: "no id" },
  ],
};
let res = await lists.POST(new Request("http://t/api/lists", { method: "POST", body: json({ list }) }));
assert.equal(res.status, 200);
const { code, version } = await res.json();
assert.match(code, /^[A-Za-z0-9_-]{22}$/);
assert.equal(version, 1);

// Read back: unknown fields and bad values cleaned
res = await one.GET(new Request("http://t"), ctx(code));
let body = await res.json();
assert.equal(body.version, 1);
assert.equal(body.list.chain, "osher-ad");
assert.equal(body.list.items.length, 2);
assert.equal(body.list.items[1].quantity, 99);
assert.equal(body.list.items[1].extra, undefined);
assert.deepEqual(Object.keys(body.list.items[0].alternates), ["rami-levy"]);

// Save: version goes up, content replaced
const changed = { ...body.list, name: "Weekly 2", items: [body.list.items[0]] };
res = await one.PUT(new Request("http://t", { method: "PUT", body: json({ list: changed }) }), ctx(code));
assert.equal((await res.json()).version, 2);
res = await one.GET(new Request("http://t"), ctx(code));
body = await res.json();
assert.equal(body.version, 2);
assert.equal(body.list.name, "Weekly 2");
assert.equal(body.list.items.length, 1);

// Unknown or malformed codes, bad bodies, too big
assert.equal((await one.GET(new Request("http://t"), ctx("A".repeat(22)))).status, 404);
assert.equal((await one.GET(new Request("http://t"), ctx("../etc"))).status, 404);
assert.equal((await one.PUT(new Request("http://t", { method: "PUT", body: json({ list: changed }) }), ctx("B".repeat(22)))).status, 404);
assert.equal((await lists.POST(new Request("http://t", { method: "POST", body: "{" }))).status, 400);
assert.equal((await lists.POST(new Request("http://t", { method: "POST", body: json({ list: { name: "", items: [] } }) }))).status, 400);
assert.equal((await lists.POST(new Request("http://t", { method: "POST", body: "x".repeat(300_000) }))).status, 413);

// Health check runs (CI's database user may write anywhere, so only syncWrite is asserted)
body = await (await health.GET()).json();
assert.equal(body.syncWrite, true);

console.log("list sync: all checks passed");
process.exit(0);
