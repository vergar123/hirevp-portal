"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { isMobileBrowser } from "@/lib/device";
import { startTicker } from "@/app/_components/ticker";

/* ==========================================================================
   "The tab is open" (desktop / laptop only; phones and tablets cannot clock in at all).
   1. HEARTBEAT: every 30 s the page tells the server the tab is open. 2 minutes of silence = the database ends the session
      at the last heartbeat (the time the tab was closed is not counted). Opening the portal again within 8 hours resumes it.
   2. WARNING: while clocked in (or on a break), closing the tab shows the browser's "Leave site?" box (its wording cannot be changed).
      If they press "Stay", our message is shown. Nothing is shown while they are just working.
   `working` is set by the server at page load (layout), by the clock buttons, and by every heartbeat answer.
   ========================================================================== */

const BEAT_MS = 30_000;
export const BEAT_NOW_EVENT = "vp-beat-now"; // the clock buttons fire this so a change shows up at once

let working = false;
export function setWorking(next: boolean) {
  working = next;
}

const subscribeNever = () => () => {};

export const KEEP_TAB_OPEN_MESSAGE = "You are currently clocked in. Please do not close this tab. If it is closed, your clock pauses automatically (the time it stays closed is not counted) and resumes when you reopen the portal.";

export function VpPresence({ token, initialWorking = false }: { token: string; initialWorking?: boolean }) {
  const router = useRouter();
  const mobile = useSyncExternalStore(subscribeNever, isMobileBrowser, () => false);
  const [showMessage, setShowMessage] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // the server tells us at page load whether they are clocked in (the clock buttons and the heartbeat keep it up to date afterwards)
  useEffect(() => { if (initialWorking) setWorking(true); }, [initialWorking]);

  useEffect(() => {
    if (mobile || isMobileBrowser()) return; // (the first render on the server and in hydration cannot know yet)
    let timer: ReturnType<typeof setTimeout> | undefined;

    const beat = async () => {
      try {
        const res = await fetch("/api/vp-heartbeat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }), cache: "no-store" });
        if (!res.ok) return;
        const d = (await res.json()) as { state?: string; resumed?: boolean };
        if (d.state !== "working" && d.state !== "idle") return;
        const wasWorking = working;
        working = d.state === "working";
        if (d.resumed) {
          setNotice("Welcome back! Your time is running again. The time the tab was closed is not counted.");
          clearTimeout(timer);
          timer = setTimeout(() => setNotice(null), 9000);
        }
        if (d.resumed || wasWorking !== working) router.refresh();
      } catch {
        /* offline: the next beat tries again */
      }
    };

    void beat();
    const stopTicker = startTicker(BEAT_MS, () => void beat());
    const onVisible = () => { if (document.visibilityState === "visible") void beat(); };
    const onNow = () => void beat();
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!working) return;
      e.preventDefault(); // the browser shows its own generic "Leave site?" box and ignores custom wording
      e.returnValue = "";
      // shown only if they pressed "Stay" (while the browser's box is open, timers are paused; if they leave, the page is gone)
      setTimeout(() => setShowMessage(true), 150);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(BEAT_NOW_EVENT, onNow);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      stopTicker();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(BEAT_NOW_EVENT, onNow);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [token, mobile, router]);

  if (mobile) return null;
  if (showMessage) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setShowMessage(false)}>
        <div role="alertdialog" aria-modal="true" className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl" onClick={(e) => e.stopPropagation()}>
          <p className="text-sm leading-relaxed text-gray-700">{KEEP_TAB_OPEN_MESSAGE}</p>
          <button type="button" autoFocus onClick={() => setShowMessage(false)} className="mt-5 w-full cursor-pointer rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700">Got it</button>
        </div>
      </div>
    );
  }
  if (!notice) return null;
  return (
    <div role="status" className="fixed bottom-4 left-4 z-40 max-w-xs rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-xl">
      {notice}
    </div>
  );
}
