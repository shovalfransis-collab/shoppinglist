"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n";
import { shareLink } from "@/lib/sync";
import type { ShoppingListData } from "@/lib/storage";

// "Share and sync": keeps one list the same on several devices (your phone and your partner's).
// Anyone who has the link can see and change the list, so the panel says so before it starts.
export default function SharePanel({
  list,
  onShare,
  onStopSharing,
  syncProblem,
}: {
  list: ShoppingListData;
  onShare: () => Promise<boolean>;
  onStopSharing: () => void;
  syncProblem: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const link = list.sync ? shareLink(list.sync.code) : null;

  async function start() {
    setBusy(true);
    setFailed(!(await onShare()));
    setBusy(false);
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="mb-4">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="min-h-11 rounded-lg border border-line bg-surface px-4 font-bold"
      >
        {list.sync ? t.share.synced : t.share.open}
      </button>
      {open && (
        <div className="mt-3 space-y-3 rounded-xl border border-line bg-surface p-4">
          {!list.sync ? (
            <>
              <p className="text-muted">{t.share.intro}</p>
              <button
                type="button"
                onClick={start}
                disabled={busy}
                className="min-h-11 rounded-lg bg-go px-4 font-bold text-go-ink disabled:opacity-40"
              >
                {busy ? t.share.starting : t.share.start}
              </button>
            </>
          ) : (
            <>
              <p className="text-muted">{t.share.linkIntro}</p>
              <div className="flex flex-wrap gap-2">
                <label htmlFor="share-link" className="sr-only">
                  {t.share.linkLabel}
                </label>
                <input
                  id="share-link"
                  readOnly
                  dir="ltr"
                  value={link ?? ""}
                  onFocus={(e) => e.target.select()}
                  className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-ground px-3 text-sm"
                />
                <button type="button" onClick={copy} className="min-h-11 rounded-lg border border-line px-4 font-bold">
                  {copied ? t.share.copied : t.share.copy}
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  onStopSharing();
                  setCopied(false);
                }}
                className="min-h-11 rounded-lg px-2 text-sm font-bold text-danger underline decoration-line underline-offset-4"
              >
                {t.share.stop}
              </button>
            </>
          )}
          {(failed || syncProblem) && (
            <p role="status" className="text-sm text-danger">
              {t.share.problem}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
