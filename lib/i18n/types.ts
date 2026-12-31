// Shared i18n types. To add a language: add its code to LOCALES, create <code>.ts with a
// Dictionary, register it in index.tsx, and give every category a name in lib/categories.ts.

export const LOCALES = ["en", "he"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";
export const RTL_LOCALES: readonly Locale[] = ["he"];

// Codes the API can send back instead of English text; the client translates them.
export type ErrorCode = "bad_request" | "missing_key" | "agent_failed" | "offline";

// Every key here must exist in every language file, or the build fails.
export type Dictionary = {
  languageName: string; // the language's own name, shown on the switch
  switchLanguageLabel: string; // aria-label for the switch
  meta: { title: string; description: string };
  title: string;
  subtitle: string;
  progress: (checked: number, total: number) => string;
  allInCart: string;
  clearChecked: (count: number) => string;
  emptyIntro: string;
  emptyExample: string;
  emptyOutro: string;
  sortingLabel: string;
  sorting: string;
  quantityLabel: (name: string) => string;
  increaseQuantity: string;
  decreaseQuantity: string;
  removeItem: (name: string) => string;
  itemToAdd: string;
  placeholder: string;
  addItem: string;
  errors: Record<ErrorCode, string>;
  // Several lists
  defaultListName: string; // name given to the list created from an older single-list save
  chooseList: string;
  noLists: string;
  newListLabel: string;
  newListPlaceholder: string;
  createList: string;
  listSummary: (total: number, left: number) => string;
  backToLists: string;
  deleteListLabel: (name: string) => string;
  // Confirmation pop-ups
  cancel: string;
  clearList: string;
  clearListTitle: string;
  clearListBody: (count: number) => string;
  clearListConfirm: string;
  deleteListTitle: (name: string) => string;
  deleteListBody: (count: number) => string;
  deleteListConfirm: string;
  deleteCategoryTitle: (name: string) => string;
  deleteCategoryBody: (count: number) => string;
  deleteCategoryConfirm: string;
  // Share a list between devices
  share: {
    open: string;
    synced: string;
    intro: string;
    start: string;
    starting: string;
    linkIntro: string;
    linkLabel: string;
    copy: string;
    copied: string;
    stop: string;
    problem: string;
  };
  // Price comparison (prices come from the nightly scan of three chains)
  prices: {
    open: string;
    close: string;
    intro: string;
    linkItem: (name: string) => string;
    changeLink: (name: string) => string;
    linkedTo: (product: string) => string;
    searchLabel: string;
    searchPlaceholder: string;
    search: string;
    searching: string;
    chainFilter: string;
    allChains: string;
    noResults: string;
    pick: string;
    notSold: string;
    verdictTitle: string;
    needLinked: string;
    cheapest: string;
    total: (amount: string) => string;
    hasAll: string;
    missingCount: (count: number) => string;
    dataDate: (date: string) => string;
    noDataDate: string;
    staleWarning: string;
    reference: string;
    listChain: string;
    anyChain: string;
    remembered: string;
    replacedBy: (chain: string, product: string) => string;
    notAt: (item: string) => string;
    pickReplacement: string;
    pickReplacementFor: (item: string, chain: string) => string;
    usingReplacement: (item: string, product: string) => string;
    removeReplacement: string;
    removeReplacementFor: (item: string, chain: string) => string;
    errors: Record<PriceErrorCode, string>;
  };
};

// Codes the price API can send back; the client translates them.
export type PriceErrorCode = "bad_request" | "missing_db" | "db_failed" | "offline";
