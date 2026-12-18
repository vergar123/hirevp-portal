"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { isMobileBrowser } from "@/lib/device";

const BEAT_MS = 45_000; // the database treats 2 minutes of silence as "the tab was closed"
export const BEAT_NOW_EVENT = "vp-beat-now"; // the clock buttons fire this so a change shows up at once

const subscribeNever = () => () => {};

// Sits on every VP page. Tells the server "this tab is open" (desktop / laptop only) and asks "are you sure?" before the tab is closed while working.
export function VpPresence({ token }: { token: string }) {
  const router = useRouter();
  const mobile = useSyncExternalStore(subscribeNever, isMobileBrowser, () => false);
  const working = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false); // drives the reminder below (the ref is for the beforeunload handler)

  useEffect(() => {
    if (mobile || isMobileBrowser()) return; // (the first render on the server and in hydration cannot know yet)
    let timer: ReturnType<typeof setTimeout> | undefined;

    const beat = async () => {
      try {
        const res = await fetch("/api/vp-heartbeat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }), cache: "no-store" });
        if (!res.ok) return;
        const d = (await res.json()) as { state?: string; resumed?: boolean };
        const wasWorking = working.current;
        working.current = d.state === "working";
        setIsWorking(working.current);
        if (d.resumed) {
          setNotice("Welcome back! Your time is running again. The time the tab was closed is not counted.");
          clearTimeout(timer);
          timer = setTimeout(() => setNotice(null), 9000);
        }
        if (d.resumed || wasWorking !== working.current) router.refresh();
      } catch {
        /* offline: the next beat tries again */
      }
    };

    void beat();
    const id = setInterval(() => void beat(), BEAT_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void beat(); };
    const onNow = () => void beat();
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!working.current) return;
      e.preventDefault(); // the browser shows its own "Leave site?" box (websites cannot change its wording)
      e.returnValue = "";
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(BEAT_NOW_EVENT, onNow);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      clearInterval(id);
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(BEAT_NOW_EVENT, onNow);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [token, mobile, router]);

  if (mobile) return null;
  if (notice) {
    return (
      <div role="status" className="fixed bottom-4 left-4 z-40 max-w-xs rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-xl">
        {notice}
      </div>
    );
  }
  // The browser's own "Leave site?" box cannot be reworded, so the explanation lives here, in plain sight while the VP is clocked in.
  if (!isWorking) return null;
  return (
    <div role="note" className="fixed bottom-4 left-4 z-30 max-w-xs rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs leading-relaxed text-slate-600 shadow-lg">
      <p className="font-semibold text-slate-800">You&apos;re clocked in</p>
      <p>Please keep this tab open while you work. If it is closed, your time pauses automatically and resumes when you reopen the portal.</p>
    </div>
  );
}
