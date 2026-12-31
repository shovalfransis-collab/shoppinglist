"use client";

import { useEffect, useRef, useState } from "react";
import { dictionaries, getCurrentLocale } from "@/lib/i18n";
import { loadLists, saveLists, MAX_LIST_NAME, type Item, type ShoppingListData } from "@/lib/storage";
import ListPicker from "./ListPicker";
import ListView from "./ListView";
import type { ChainId } from "@/lib/chains";
import { contentKey, pullList, pushList, PULL_EVERY_MS, PUSH_AFTER_MS, startSync } from "@/lib/sync";

// Owns all the lists. Always opens on the picker; opening a list shows it with a back button.
export default function ShoppingApp() {
  const [lists, setLists] = useState<ShoppingListData[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading localStorage must wait for the browser
    setLists(loadLists(dictionaries[getCurrentLocale()].defaultListName));
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (loaded) saveLists(lists);
  }, [lists, loaded]);

  // ---- Sync between devices (only for lists that have a sync code) ----
  // What the server last had for each synced list, so we only send real changes.
  const sentRef = useRef(new Map<string, string>());
  const timersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const listsRef = useRef(lists);
  const [syncProblem, setSyncProblem] = useState(false);
  useEffect(() => {
    listsRef.current = lists;
  }, [lists]);

  // Send a synced list shortly after it changes here.
  useEffect(() => {
    if (!loaded) return;
    for (const list of lists) {
      if (!list.sync) continue;
      const key = contentKey(list);
      if (!sentRef.current.has(list.id)) sentRef.current.set(list.id, key); // just loaded: nothing new yet
      if (sentRef.current.get(list.id) === key) continue;
      clearTimeout(timersRef.current.get(list.id));
      const { id } = list;
      const code = list.sync.code;
      timersRef.current.set(
        id,
        setTimeout(async () => {
          timersRef.current.delete(id);
          const current = listsRef.current.find((l) => l.id === id);
          if (!current?.sync) return;
          const sentKey = contentKey(current);
          const res = await pushList(code, current);
          setSyncProblem(res === null);
          if (!res) return; // stays different from sentRef, so the next change or pull retries
          sentRef.current.set(id, sentKey);
          setLists((prev) => prev.map((l) => (l.id === id && l.sync ? { ...l, sync: { code, version: res.version } } : l)));
        }, PUSH_AFTER_MS),
      );
    }
  }, [lists, loaded]);

  // Fetch changes made on other devices: every few seconds, and when the app comes back to view.
  useEffect(() => {
    if (!loaded) return;
    async function pullAll() {
      if (document.visibilityState !== "visible") return;
      for (const list of listsRef.current) {
        if (!list.sync || timersRef.current.has(list.id)) continue; // a local change is on its way
        if (sentRef.current.get(list.id) !== contentKey(list)) continue; // unsent local change
        const res = await pullList(list.sync.code);
        if (!res) continue;
        if (res.version <= list.sync.version) continue;
        const code = list.sync.code;
        setLists((prev) =>
          prev.map((l) => {
            if (l.id !== list.id || timersRef.current.has(l.id) || sentRef.current.get(l.id) !== contentKey(l)) return l;
            const next = { ...l, name: res.list.name, items: res.list.items, chain: res.list.chain, sync: { code, version: res.version } };
            sentRef.current.set(l.id, contentKey(next));
            return next;
          }),
        );
      }
    }
    pullAll();
    const timer = setInterval(pullAll, PULL_EVERY_MS);
    document.addEventListener("visibilitychange", pullAll);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", pullAll);
    };
  }, [loaded]);

  // Opening a share link (/?list=<code>) adds that list here, or opens it if it's already here.
  useEffect(() => {
    if (!loaded) return;
    const code = new URLSearchParams(window.location.search).get("list");
    if (!code) return;
    window.history.replaceState(null, "", window.location.pathname);
    const existing = listsRef.current.find((l) => l.sync?.code === code);
    if (existing) {
      openList(existing.id);
      return;
    }
    pullList(code).then((res) => {
      if (!res) {
        setSyncProblem(true);
        return;
      }
      const list: ShoppingListData = {
        id: crypto.randomUUID(),
        name: res.list.name,
        items: res.list.items,
        chain: res.list.chain,
        sync: { code, version: res.version },
      };
      sentRef.current.set(list.id, contentKey(list));
      setLists((prev) => [...prev, list]);
      openList(list.id);
    });
  }, [loaded]);

  async function shareList(listId: string): Promise<boolean> {
    const list = listsRef.current.find((l) => l.id === listId);
    if (!list) return false;
    if (list.sync) return true;
    const res = await startSync(list);
    if (!res) return false;
    sentRef.current.set(listId, contentKey(list));
    setLists((prev) => prev.map((l) => (l.id === listId ? { ...l, sync: { code: res.code, version: res.version } } : l)));
    return true;
  }

  // Stops syncing on this device only; the shared copy and other devices keep it.
  function stopSharing(listId: string) {
    clearTimeout(timersRef.current.get(listId));
    timersRef.current.delete(listId);
    sentRef.current.delete(listId);
    setLists((prev) => prev.map((l) => (l.id === listId ? { ...l, sync: undefined } : l)));
  }

  // The phone's back gesture / browser back button returns to the picker instead of leaving the site.
  useEffect(() => {
    const onPop = () => setActiveId(null);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function openList(id: string) {
    window.history.pushState(null, "");
    setActiveId(id);
  }

  function goBack() {
    window.history.back(); // fires popstate, which shows the picker
  }

  function createList(name: string) {
    const list: ShoppingListData = { id: crypto.randomUUID(), name: name.slice(0, MAX_LIST_NAME), items: [] };
    setLists((prev) => [...prev, list]);
    openList(list.id);
  }

  function deleteList(id: string) {
    setLists((prev) => prev.filter((l) => l.id !== id));
  }

  // Keyed by list id (not "the open list") so a slow AI answer still lands in the right list.
  function updateItems(listId: string, updater: (items: Item[]) => Item[]) {
    setLists((prev) => prev.map((l) => (l.id === listId ? { ...l, items: updater(l.items) } : l)));
  }

  function setListChain(listId: string, chain: ChainId | null) {
    setLists((prev) => prev.map((l) => (l.id === listId ? { ...l, chain } : l)));
  }

  if (!loaded) return null;

  const active = lists.find((l) => l.id === activeId);
  if (active) {
    return (
      <ListView
        key={active.id}
        list={active}
        updateItems={(updater) => updateItems(active.id, updater)}
        setChain={(chain) => setListChain(active.id, chain)}
        onShare={() => shareList(active.id)}
        onStopSharing={() => stopSharing(active.id)}
        syncProblem={syncProblem}
        onBack={goBack}
      />
    );
  }

  return <ListPicker lists={lists} onOpen={openList} onCreate={createList} onDelete={deleteList} />;
}
