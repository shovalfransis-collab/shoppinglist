// The supermarket chains we compare, with the one reference branch whose shelf prices the
// nightly scan stores (repo price-portal-test). Safe to import from client components.

export const CHAINS = [
  { id: "shufersal", branch: "117", name: { en: "Shufersal", he: "שופרסל" } },
  { id: "rami-levy", branch: "733", name: { en: "Rami Levy", he: "רמי לוי" } },
  { id: "osher-ad", branch: "024", name: { en: "Osher Ad", he: "אושר עד" } },
] as const;

export type ChainId = (typeof CHAINS)[number]["id"];

export const CHAIN_IDS: readonly ChainId[] = CHAINS.map((c) => c.id);

export function isChainId(value: unknown): value is ChainId {
  return typeof value === "string" && (CHAIN_IDS as readonly string[]).includes(value);
}

// Data older than this gets a warning on the verdict screen.
export const STALE_AFTER_DAYS = 3;

// One product found by name search: its barcode, a display name, and the shelf price per chain
// (missing chain = not sold at that chain's reference branch).
export type ProductHit = {
  barcode: string;
  name: string;
  prices: Partial<Record<ChainId, number>>;
  // Loose produce has a different in-store code at each chain. When products with exactly the
  // same name are joined into one hit, this holds each chain's own barcode.
  barcodes?: Partial<Record<ChainId, string>>;
};

export type ChainVerdict = {
  chain: ChainId;
  total: number; // sum of price × quantity over the items this chain has
  found: number; // how many of the items have a price here
  missing: number[]; // positions (in the request's items) of the items with no price here
  fileDate: string | null; // ISO date of the chain's newest price file
  stale: boolean; // fileDate older than STALE_AFTER_DAYS, or unknown
};
