// Client side of list sync: the parts of a list that are shared, and the calls to our API.

import type { ShoppingListData } from "./storage";

export type SyncedContent = Pick<ShoppingListData, "name" | "items"> & { chain: ShoppingListData["chain"] | null };

export const PULL_EVERY_MS = 15_000;
export const PUSH_AFTER_MS = 800;

export function syncedContent(list: ShoppingListData): SyncedContent {
  return { name: list.name, items: list.items, chain: list.chain ?? null };
}

// Compared to know whether this device has changes the server hasn't seen.
export function contentKey(list: ShoppingListData): string {
  return JSON.stringify(syncedContent(list));
}

export function shareLink(code: string): string {
  return `${window.location.origin}/?list=${code}`;
}

async function call<T>(url: string, init?: RequestInit): Promise<T | null> {
  try {
    const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" }, cache: "no-store" });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null; // offline: try again later
  }
}

export const startSync = (list: ShoppingListData) =>
  call<{ code: string; version: number }>("/api/lists", { method: "POST", body: JSON.stringify({ list: syncedContent(list) }) });

export const pullList = (code: string) => call<{ list: SyncedContent; version: number }>(`/api/lists/${code}`);

export const pushList = (code: string, list: ShoppingListData) =>
  call<{ version: number }>(`/api/lists/${code}`, { method: "PUT", body: JSON.stringify({ list: syncedContent(list) }) });
