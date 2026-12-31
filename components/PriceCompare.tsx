"use client";

import { useId, useState } from "react";
import { CHAINS, type ChainId, type ChainVerdict, type ProductHit } from "@/lib/chains";
import { useLocale, useT, type PriceErrorCode } from "@/lib/i18n";
import { rememberMatch, type Item, type ProductLink } from "@/lib/storage";

// Price comparison for one list: link each item to an exact product (by barcode), then see the
// list's total at each chain's reference branch. Prices come from the nightly scan via our API.
// Picks are remembered per item name on this device, and a chain that doesn't sell the linked
// product can get its own replacement, so the totals compare the same basket.
export default function PriceCompare({
  items,
  updateItems,
  chain,
  setChain,
}: {
  items: Item[];
  updateItems: (updater: (items: Item[]) => Item[]) => void;
  chain: ChainId | null; // the list is tied to this chain (null = compare all)
  setChain: (chain: ChainId | null) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [open, setOpen] = useState(false);
  const [linking, setLinking] = useState<Item | null>(null); // item whose product search is open
  const [replacing, setReplacing] = useState<{ item: Item; chain: ChainId } | null>(null);
  const [verdict, setVerdict] = useState<{ chains: ChainVerdict[]; linked: Item[] } | null>(null);
  const [error, setError] = useState<PriceErrorCode | null>(null);

  const linked = items.filter((i) => i.barcode);
  const chainName = (id: ChainId) => CHAINS.find((c) => c.id === id)!.name[locale];

  async function loadVerdict(list: Item[]) {
    const withBarcode = list.filter((i) => i.barcode);
    if (withBarcode.length === 0) {
      setVerdict(null);
      return;
    }
    try {
      const res = await fetch("/api/products/verdict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: withBarcode.map((i) => ({
            barcode: i.barcode,
            quantity: i.quantity,
            alternates: Object.fromEntries(Object.entries(i.alternates ?? {}).map(([c, link]) => [c, link.barcode])),
          })),
        }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.chains)) {
        // Keep the items the answer is about: `missing` holds positions in this array.
        setVerdict({ chains: data.chains, linked: withBarcode });
        setError(null);
      } else {
        setError(data.error in t.prices.errors ? data.error : "db_failed");
      }
    } catch {
      setError("offline");
    }
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    setLinking(null);
    setReplacing(null);
    if (next) loadVerdict(items);
  }

  // Apply a change to one item, remember the pick for next time, and refresh the totals.
  function changeItem(item: Item, change: (i: Item) => Item) {
    const nextItems = items.map((i) => (i.id === item.id ? change(i) : i));
    updateItems(() => nextItems);
    const updated = nextItems.find((i) => i.id === item.id);
    if (updated) rememberMatch(updated);
    setLinking(null);
    setReplacing(null);
    loadVerdict(nextItems);
  }

  function linkProduct(item: Item, product: ProductHit) {
    // A product joined from several chains (loose produce) brings each chain's own code along as
    // a replacement; otherwise a new main product makes old replacements meaningless.
    const alternates: Partial<Record<ChainId, ProductLink>> = {};
    for (const [c, barcode] of Object.entries(product.barcodes ?? {})) {
      if (barcode !== product.barcode) alternates[c as ChainId] = { barcode, productName: product.name };
    }
    changeItem(item, (i) => ({
      ...i,
      barcode: product.barcode,
      productName: product.name,
      alternates: Object.keys(alternates).length > 0 ? alternates : undefined,
    }));
  }

  function setReplacement(item: Item, at: ChainId, product: ProductHit | null) {
    changeItem(item, (i) => {
      const alternates = { ...i.alternates };
      if (product) alternates[at] = { barcode: product.barcodes?.[at] ?? product.barcode, productName: product.name };
      else delete alternates[at];
      return { ...i, alternates: Object.keys(alternates).length > 0 ? alternates : undefined };
    });
  }

  const shown = verdict?.chains.filter((v) => chain === null || v.chain === chain) ?? [];
  const cheapest =
    chain === null
      ? shown
          .filter((v) => v.found > 0)
          .reduce<ChainVerdict | null>(
            (best, v) =>
              best === null || v.found > best.found || (v.found === best.found && v.total < best.total) ? v : best,
            null,
          )
      : null;

  return (
    <section className="mb-6">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="min-h-11 rounded-lg border border-line bg-surface px-4 font-bold"
      >
        {open ? t.prices.close : t.prices.open}
      </button>

      {open && (
        <div className="mt-3 space-y-4 rounded-xl border border-line bg-surface p-4">
          <p className="text-muted">{t.prices.intro}</p>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="list-chain" className="font-bold">
              {t.prices.listChain}
            </label>
            <select
              id="list-chain"
              value={chain ?? "all"}
              onChange={(e) => setChain(e.target.value === "all" ? null : (e.target.value as ChainId))}
              className="min-h-11 rounded-lg border border-line bg-ground px-2"
            >
              <option value="all">{t.prices.anyChain}</option>
              {CHAINS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name[locale]}
                </option>
              ))}
            </select>
          </div>

          <ul className="space-y-1">
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    setReplacing(null);
                    setLinking(linking?.id === item.id ? null : item);
                  }}
                  aria-expanded={linking?.id === item.id}
                  aria-label={item.barcode ? t.prices.changeLink(item.name) : t.prices.linkItem(item.name)}
                  className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-start hover:bg-ground"
                >
                  <span aria-hidden>{item.barcode ? "✓" : "○"}</span>
                  <span dir="auto" className="min-w-0 flex-1">
                    {item.name}
                    {item.barcode && (
                      <span dir="auto" className="block text-sm text-muted">
                        {t.prices.linkedTo(item.productName ?? item.barcode)}
                      </span>
                    )}
                    {Object.entries(item.alternates ?? {}).map(([c, link]) => (
                      <span key={c} dir="auto" className="block text-sm text-muted">
                        {t.prices.replacedBy(chainName(c as ChainId), link.productName)}
                      </span>
                    ))}
                  </span>
                </button>
                {linking?.id === item.id && (
                  <ProductSearch
                    initialQuery={item.name}
                    initialChain={chain ?? "all"}
                    onPick={(p) => linkProduct(item, p)}
                  />
                )}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">{t.prices.remembered}</p>

          {error && (
            <p role="status" className="text-sm text-danger">
              {t.prices.errors[error]}
            </p>
          )}

          <div>
            <h3 className="font-display text-xl font-bold">{t.prices.verdictTitle}</h3>
            {linked.length === 0 || !verdict ? (
              <p className="mt-1 text-muted">{t.prices.needLinked}</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {shown.map((v) => {
                  const date = v.fileDate
                    ? new Date(v.fileDate).toLocaleDateString(locale === "he" ? "he-IL" : "en-GB")
                    : null;
                  const missingItems = v.missing.map((index) => verdict.linked[index]).filter(Boolean);
                  const replaced = verdict.linked.filter((i) => i.alternates?.[v.chain]);
                  return (
                    <li key={v.chain} className="rounded-lg border border-line p-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-bold">
                          {chainName(v.chain)}
                          {cheapest?.chain === v.chain && (
                            <span className="ms-2 rounded-md bg-go px-1.5 text-sm text-go-ink">{t.prices.cheapest}</span>
                          )}
                        </span>
                        <span className="font-display text-2xl font-bold">{t.prices.total(v.total.toFixed(2))}</span>
                      </div>
                      <p className="text-sm text-muted">
                        {v.missing.length === 0 ? t.prices.hasAll : t.prices.missingCount(v.missing.length)}
                        {" · "}
                        {date ? t.prices.dataDate(date) : t.prices.noDataDate}
                      </p>
                      {v.stale && <p className="text-sm text-danger">{t.prices.staleWarning}</p>}

                      {(missingItems.length > 0 || replaced.length > 0) && (
                        <ul className="mt-2 space-y-1">
                          {missingItems.map((item) => {
                            const isOpen = replacing?.item.id === item.id && replacing.chain === v.chain;
                            return (
                              <li key={item.id}>
                                <div className="flex flex-wrap items-center gap-2">
                                  <span dir="auto" className="min-w-0 flex-1 text-sm">
                                    {t.prices.notAt(item.name)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setLinking(null);
                                      setReplacing(isOpen ? null : { item, chain: v.chain });
                                    }}
                                    aria-expanded={isOpen}
                                    aria-label={t.prices.pickReplacementFor(item.name, chainName(v.chain))}
                                    className="min-h-11 rounded-lg border border-line px-3 text-sm font-bold"
                                  >
                                    {t.prices.pickReplacement}
                                  </button>
                                </div>
                                {isOpen && (
                                  <ProductSearch
                                    initialQuery={item.name}
                                    initialChain={v.chain}
                                    onPick={(p) => setReplacement(item, v.chain, p)}
                                  />
                                )}
                              </li>
                            );
                          })}
                          {replaced.map((item) => (
                            <li key={item.id} className="flex flex-wrap items-center gap-2">
                              <span dir="auto" className="min-w-0 flex-1 text-sm text-muted">
                                {t.prices.usingReplacement(item.name, item.alternates![v.chain]!.productName)}
                              </span>
                              <button
                                type="button"
                                onClick={() => setReplacement(item, v.chain, null)}
                                aria-label={t.prices.removeReplacementFor(item.name, chainName(v.chain))}
                                className="min-h-11 rounded-lg border border-line px-3 text-sm"
                              >
                                {t.prices.removeReplacement}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="mt-2 text-sm text-muted">{t.prices.reference}</p>
          </div>
        </div>
      )}
    </section>
  );
}

function ProductSearch({
  initialQuery,
  initialChain,
  onPick,
}: {
  initialQuery: string;
  initialChain: ChainId | "all";
  onPick: (p: ProductHit) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [query, setQuery] = useState(initialQuery);
  const [chain, setChain] = useState<ChainId | "all">(initialChain);
  const [results, setResults] = useState<ProductHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PriceErrorCode | null>(null);
  const id = useId(); // more than one search can be open (an item and a replacement)

  async function search(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const params = new URLSearchParams({ q: query, chain });
      const res = await fetch(`/api/products/search?${params}`);
      const data = await res.json();
      if (res.ok && Array.isArray(data.products)) {
        setResults(data.products);
        setError(null);
      } else {
        setError(data.error in t.prices.errors ? data.error : "db_failed");
      }
    } catch {
      setError("offline");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ms-6 mt-2 mb-3 space-y-2">
      <form onSubmit={search} className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor={`${id}-query`}>
          {t.prices.searchLabel}
        </label>
        <input
          id={`${id}-query`}
          dir="auto"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.prices.searchPlaceholder}
          autoComplete="off"
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-ground px-3"
        />
        <label className="sr-only" htmlFor={`${id}-chain`}>
          {t.prices.chainFilter}
        </label>
        <select
          id={`${id}-chain`}
          value={chain}
          onChange={(e) => setChain(e.target.value as ChainId | "all")}
          className="min-h-11 rounded-lg border border-line bg-ground px-2"
        >
          <option value="all">{t.prices.allChains}</option>
          {CHAINS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name[locale]}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={busy || query.trim().length < 2}
          className="min-h-11 rounded-lg bg-go px-4 font-bold text-go-ink disabled:opacity-40"
        >
          {busy ? t.prices.searching : t.prices.search}
        </button>
      </form>

      {error && (
        <p role="status" className="text-sm text-danger">
          {t.prices.errors[error]}
        </p>
      )}
      {results?.length === 0 && <p className="text-sm text-muted">{t.prices.noResults}</p>}

      {results && results.length > 0 && (
        <ul className="divide-y divide-line">
          {results.map((p) => (
            <li key={p.barcode} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p dir="auto">{p.name}</p>
                <p className="text-sm text-muted">
                  {CHAINS.map((c) => (
                    <span key={c.id} className="me-3 inline-block">
                      {c.name[locale]}:{" "}
                      {p.prices[c.id] !== undefined ? t.prices.total(p.prices[c.id]!.toFixed(2)) : t.prices.notSold}
                    </span>
                  ))}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onPick(p)}
                className="min-h-11 shrink-0 rounded-lg border border-line px-3 font-bold"
              >
                {t.prices.pick}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
