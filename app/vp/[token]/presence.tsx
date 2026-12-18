"use client";

import { useEffect, useSyncExternalStore } from "react";
import { isMobileBrowser } from "@/lib/device";

/* ==========================================================================
   "Please keep this tab open" (desktop / laptop only, phones and tablets cannot clock in at all).
   LITE VERSION: it only WARNS. The clock does not pause by itself yet (that comes with the heartbeat update).
   The clock buttons tell us when the VP is clocked in (setWorking); while they are, closing the tab asks "Leave site?" first.
   The module-level flag survives moving between VP pages (the layout stays mounted), but not a full page reload.
   ========================================================================== */

let working = false;
const listeners = new Set<() => void>();
export function setWorking(next: boolean) {
  if (working === next) return;
  working = next;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const subscribeNever = () => () => {};

export const KEEP_TAB_OPEN_MESSAGE = "You are currently clocked in. Please do not close this tab. In the next update, your clock will pause automatically when the tab is closed, so please practice keeping this tab open while you work.";

export function VpPresence() {
  const mobile = useSyncExternalStore(subscribeNever, isMobileBrowser, () => false);
  const isWorking = useSyncExternalStore(subscribe, () => working, () => false);

  useEffect(() => {
    if (mobile) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!working) return;
      e.preventDefault(); // browsers show their own generic "Leave site?" box and ignore custom wording, so our message is also shown on the page
      e.returnValue = KEEP_TAB_OPEN_MESSAGE;
      return KEEP_TAB_OPEN_MESSAGE;
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [mobile]);

  if (mobile || !isWorking) return null;
  return (
    <div role="note" className="fixed bottom-4 left-4 z-30 max-w-xs rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900 shadow-lg">
      <p>{KEEP_TAB_OPEN_MESSAGE}</p>
    </div>
  );
}
