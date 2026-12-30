"use client";

import { useEffect, useRef, useState } from "react";
import { startTicker } from "@/app/_components/ticker";
import { SOUND_ALARM } from "@/app/_components/sound";
import type { AlarmInfo } from "@/lib/alarms";

/* ==========================================================================
   Alarms for the VP (every VP page):
   1. BREAK OVER: 1 hour after the break started, the alarm sound repeats until the VP ends the break.
   2. SHIFT OVER: when the shift they are clocked in for ends, the alarm repeats until they clock out.
   A popup on the current page lets them stop the alarm early ("Stop alarm"); it will not ring again for that same break / shift.
   The times come from the server (AlarmInfo) and the layout re-renders after every clock action, so the alarm follows the clock.
   Browsers only play sound after the page has been clicked once; if the sound is refused the popup and a blinking tab title still show.
   ========================================================================== */

const GAP_MS = 2500; // pause between two rings
const STORE = "hirevp-alarms-stopped";

function stopped(): string[] {
  try {
    return JSON.parse(sessionStorage.getItem(STORE) ?? "[]") as string[];
  } catch {
    return [];
  }
}
function remember(key: string) {
  try {
    sessionStorage.setItem(STORE, JSON.stringify([...stopped(), key].slice(-20)));
  } catch {
    /* the alarm just may ring again after a reload */
  }
}

export function VpAlarms({ info }: { info: AlarmInfo }) {
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState<string[]>(() => (typeof window === "undefined" ? [] : stopped()));
  const skew = useRef(0);

  // the server's clock against this computer's clock (refreshed whenever the layout sends new data)
  useEffect(() => {
    skew.current = new Date(info.now).getTime() - Date.now();
    const tick = () => setNowMs(Date.now() + skew.current);
    const first = setTimeout(tick, 0);
    const stopTicker = startTicker(1000, tick);
    return () => { clearTimeout(first); stopTicker(); };
  }, [info.now]);

  const due = (at: string | null, key: string | null) => (at && key && nowMs !== null && nowMs >= new Date(at).getTime() && !dismissed.includes(key) ? key : null);
  const breakKey = due(info.breakDueAt, info.breakKey);
  const shiftKey = due(info.shiftEndAt, info.shiftKey);
  const ringing = Boolean(breakKey || shiftKey);

  // the repeating sound
  useEffect(() => {
    if (!ringing) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const audio = new Audio(SOUND_ALARM);
    const ring = () => {
      if (stop) return;
      audio.currentTime = 0;
      audio.play().catch(() => {
        // the browser refused (nobody has clicked on this page yet): try again at the next click or key press
        const retry = () => { window.removeEventListener("pointerdown", retry); window.removeEventListener("keydown", retry); ring(); };
        window.addEventListener("pointerdown", retry, { once: true });
        window.addEventListener("keydown", retry, { once: true });
      });
    };
    audio.onended = () => { timer = setTimeout(ring, GAP_MS); };
    ring();
    return () => { stop = true; clearTimeout(timer); audio.onended = null; audio.pause(); };
  }, [ringing]);

  // blinking tab title, so it is noticed from another tab even when the sound is blocked
  useEffect(() => {
    if (!ringing) return;
    const base = document.title;
    let on = false;
    const id = setInterval(() => { on = !on; document.title = on ? (breakKey ? "⏰ Break is over!" : "⏰ Shift ended!") : base; }, 1000);
    return () => { clearInterval(id); document.title = base; };
  }, [ringing, breakKey]);

  if (!ringing) return null;
  const stopAlarm = () => {
    [breakKey, shiftKey].forEach((k) => k && remember(k));
    setDismissed(stopped());
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4">
      <div role="alertdialog" aria-modal="true" aria-label="Alarm" className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl">
        <div className="text-3xl" aria-hidden="true">⏰</div>
        {breakKey && <p className="mt-2 text-sm leading-relaxed text-gray-700"><strong>Your break is over.</strong> Please end your break to get back to work.</p>}
        {shiftKey && <p className="mt-2 text-sm leading-relaxed text-gray-700"><strong>Your shift has ended.</strong> Please clock out.</p>}
        <button type="button" autoFocus onClick={stopAlarm} className="mt-5 w-full cursor-pointer rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700">Stop alarm</button>
      </div>
    </div>
  );
}
