"use client";

import { useEffect, useRef, useState } from "react";
import { startTicker } from "@/app/_components/ticker";
import { SOUND_ALARM } from "@/app/_components/sound";
import type { AlarmInfo } from "@/lib/alarms";

/* ==========================================================================
   Alarms for the VP (every VP page):
   1. BREAK OVER: 1 hour after the break started, the alarm sound LOOPS (non-stop) until the VP confirms or ends the break.
   2. SHIFT OVER: when the shift they are clocked in for ends, the alarm LOOPS until they confirm or clock out.
   A popup on the current page has a "Confirm" button that stops the alarm; it will not ring again for that same break / shift.
   The times come from the server (AlarmInfo) and the layout re-renders after every clock action, so the alarm follows the clock.

   The sound is started and stopped straight from a background-proof timer (a worker, see ticker.ts), NOT from React rendering:
   a tab the VP is not looking at has its rendering and timers slowed down by the browser, and the alarm must still ring on time.
   Browsers only play sound after the page has been clicked once; if the sound is refused the popup and the blinking tab title still show.
   ========================================================================== */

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

type Due = { breakKey: string | null; shiftKey: string | null };

// Which alarms are due right now (and not confirmed yet)
function dueNow(info: AlarmInfo, nowMs: number, done: string[]): Due {
  const due = (at: string | null, key: string | null) => (at && key && nowMs >= new Date(at).getTime() && !done.includes(key) ? key : null);
  return { breakKey: due(info.breakDueAt, info.breakKey), shiftKey: due(info.shiftEndAt, info.shiftKey) };
}

export function VpAlarms({ info }: { info: AlarmInfo }) {
  const [shown, setShown] = useState<Due>({ breakKey: null, shiftKey: null });
  const audio = useRef<HTMLAudioElement | null>(null);
  const current = useRef<Due>({ breakKey: null, shiftKey: null });

  const stopSound = () => {
    const a = audio.current;
    audio.current = null;
    if (a) { a.onpause = null; a.pause(); }
  };
  const startSound = () => {
    if (audio.current) return;
    const a = new Audio(SOUND_ALARM);
    a.loop = true; // keeps ringing until the VP confirms (or ends the break / clocks out)
    audio.current = a;
    a.play().catch(() => {
      // the browser refused (nobody has clicked on this page yet): try again at the next click or key press
      const retry = () => {
        window.removeEventListener("pointerdown", retry);
        window.removeEventListener("keydown", retry);
        if (audio.current === a) void a.play().catch(() => {});
      };
      window.addEventListener("pointerdown", retry, { once: true });
      window.addEventListener("keydown", retry, { once: true });
    });
  };

  // the server's clock against this computer's clock, taken whenever new data arrives from the server
  const infoRef = useRef(info);
  const skew = useRef(0);
  useEffect(() => {
    infoRef.current = info;
    skew.current = new Date(info.now).getTime() - Date.now();
  }, [info]);

  // (re)start the timer only when the alarm times themselves change, so a page refresh does not restart a ringing alarm
  const { breakDueAt, breakKey: bKey, shiftEndAt, shiftKey: sKey } = info;
  useEffect(() => {
    let blink = false;
    const baseTitle = document.title;
    const tick = () => {
      const d = dueNow({ ...infoRef.current, breakDueAt, breakKey: bKey, shiftEndAt, shiftKey: sKey }, Date.now() + skew.current, stopped());
      const ringing = Boolean(d.breakKey || d.shiftKey);
      if (ringing) startSound(); else stopSound();
      // blinking tab title (also from another tab); restored when the alarm ends
      if (ringing) { blink = !blink; document.title = blink ? (d.breakKey ? "⏰ Break is over!" : "⏰ Shift ended!") : baseTitle; }
      else if (blink) { blink = false; document.title = baseTitle; }
      if (d.breakKey !== current.current.breakKey || d.shiftKey !== current.current.shiftKey) { current.current = d; setShown(d); }
    };
    const first = setTimeout(tick, 0);
    const stopTicker = startTicker(1000, tick);
    return () => { clearTimeout(first); stopTicker(); stopSound(); document.title = baseTitle; };
  }, [breakDueAt, bKey, shiftEndAt, sKey]);

  if (!shown.breakKey && !shown.shiftKey) return null;
  const confirm = () => {
    [shown.breakKey, shown.shiftKey].forEach((k) => k && remember(k));
    stopSound();
    current.current = { breakKey: null, shiftKey: null };
    setShown(current.current);
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4">
      <div role="alertdialog" aria-modal="true" aria-label="Alarm" className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl">
        <div className="text-3xl" aria-hidden="true">⏰</div>
        {shown.breakKey && <p className="mt-2 text-sm leading-relaxed text-gray-700"><strong>Your break is over.</strong> Please end your break to get back to work.</p>}
        {shown.shiftKey && <p className="mt-2 text-sm leading-relaxed text-gray-700"><strong>Your shift has ended.</strong> Please clock out.</p>}
        <button type="button" autoFocus onClick={confirm} className="mt-5 w-full cursor-pointer rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700">Confirm</button>
      </div>
    </div>
  );
}
