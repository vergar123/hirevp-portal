"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { isMobileBrowser } from "@/lib/device";

/* ==========================================================================
   "Please keep this tab open" (desktop / laptop only, phones and tablets cannot clock in at all).
   LITE VERSION: it only WARNS. The clock does not pause by itself yet (that comes with the heartbeat update).
   The clock buttons tell us when the VP is clocked in (setWorking); while they are, closing the tab asks "Leave site?" first.
   The message is shown AFTER they choose "Stay" in the browser's box (nothing is shown while they are just working).
   The module-level flag survives moving between VP pages (the layout stays mounted), but not a full page reload.
   ========================================================================== */

let working = false;
export function setWorking(next: boolean) {
  working = next;
}

const subscribeNever = () => () => {};

export const KEEP_TAB_OPEN_MESSAGE = "You are currently clocked in. Please do not close this tab. In the next update, your clock will pause automatically when the tab is closed, so please practice keeping this tab open while you work.";

export function VpPresence({ initialWorking = false }: { initialWorking?: boolean }) {
  const mobile = useSyncExternalStore(subscribeNever, isMobileBrowser, () => false);
  const [showMessage, setShowMessage] = useState(false);

  // the server tells us at page load whether they are clocked in (the clock buttons keep it up to date afterwards)
  useEffect(() => { if (initialWorking) setWorking(true); }, [initialWorking]);

  useEffect(() => {
    if (mobile) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!working) return;
      e.preventDefault(); // browsers show their own generic "Leave site?" box and ignore custom wording, so our message is also shown on the page
      e.returnValue = ""; // the browser's own "Leave site?" box (its wording cannot be changed)
      // The message below shows only when they pressed "Stay" (while the browser's box is open, timers are paused; if they leave, the page is gone).
      setTimeout(() => setShowMessage(true), 150);
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [mobile]);

  if (mobile || !showMessage) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setShowMessage(false)}>
      <div role="alertdialog" aria-modal="true" className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <p className="text-sm leading-relaxed text-gray-700">{KEEP_TAB_OPEN_MESSAGE}</p>
        <button type="button" autoFocus onClick={() => setShowMessage(false)} className="mt-5 w-full cursor-pointer rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700">Got it</button>
      </div>
    </div>
  );
}
