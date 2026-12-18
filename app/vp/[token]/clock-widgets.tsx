"use client";

import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { DESKTOP_ONLY_MESSAGE, isMobileBrowser } from "@/lib/device";
import { formatMinutesHHMM } from "@/lib/duration";
import { BellIcon, CoffeeIcon } from "../../admin/(protected)/icons";
import { setWorking } from "./presence";
import { breakEndAction, breakStartAction, clockInAction, clockOutAction, markNotificationsReadAction } from "./actions";

/* The live clock on the left of the clock page, in the viewer's own time zone */
const subscribeNever = () => () => {};
function browserZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, " ");
  } catch {
    return null;
  }
}

// The big clock always shows the VIEWER's own time zone (the browser's): an India viewer sees India time, a CST viewer sees CST.
// The small label under the time says which zone that is. (A time zone can still be passed in to force one.)
export function LiveClock({ timezone, nowMs }: { timezone?: string; nowMs: number }) {
  const [now, setNow] = useState(nowMs);
  // read from the browser after hydration (null on the server), without setting state inside an effect
  const zoneName = useSyncExternalStore(subscribeNever, () => timezone ?? browserZone(), () => timezone ?? null);
  useEffect(() => {
    const offset = nowMs - Date.now(); // keep to the server's clock, not the VP's device clock
    const tick = () => setNow(Date.now() + offset);
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [nowMs]);
  // The server cannot know the viewer's time zone, so the date and time are drawn only in the browser (never from server text)
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false);
  const d = new Date(now);
  const date = !mounted ? "\u00A0" : new Intl.DateTimeFormat("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: timezone }).format(d);
  const time = !mounted ? "\u00A0" : new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true, timeZone: timezone }).format(d);
  return (
    <div className="text-center text-white">
      <div className="text-lg opacity-90 sm:text-xl">{date}</div>
      <div className="mt-3 min-h-[1em] text-5xl font-bold tabular-nums sm:text-7xl">{time}</div>
      <div className="mt-2 min-h-5 text-sm opacity-70">{zoneName}</div>
    </div>
  );
}

/* "Hours today" as HH:MM, ticking up while the VP is clocked in */
export function HoursToday({ minutes, openSinceMs, nowMs }: { minutes: number; openSinceMs: number | null; nowMs: number }) {
  const [shown, setShown] = useState(minutes);
  useEffect(() => {
    if (openSinceMs === null) return;
    const base = minutes - Math.floor((nowMs - openSinceMs) / 60000); // minutes from earlier sessions in this shift
    const offset = nowMs - Date.now();
    const tick = () => setShown(base + Math.max(0, Math.floor((Date.now() + offset - openSinceMs) / 60000)));
    tick();
    const id = setInterval(tick, 10_000);
    return () => clearInterval(id);
  }, [minutes, openSinceMs, nowMs]);
  return <span suppressHydrationWarning className="tabular-nums">{formatMinutesHHMM(openSinceMs === null ? minutes : shown)}</span>;
}

type ClientChoice = { id: string; name: string };

/* Clock in / Take a break / Clock out */
export function ClockControls({
  token,
  clients,
  clockedIn,
  sinceLabel,
  onBreak,
  breakSinceLabel,
  workingClientName,
}: {
  token: string;
  clients: ClientChoice[];
  clockedIn: boolean;
  sinceLabel: string;
  onBreak: boolean;
  breakSinceLabel: string;
  workingClientName?: string | null; // the client chosen at clock-in (shown while clocked in)
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [clientId, setClientId] = useState<string>(clients.length === 1 ? clients[0].id : "");

  const mobile = useSyncExternalStore(subscribeNever, isMobileBrowser, () => false);
  const [desktopOnly, setDesktopOnly] = useState(false);

  const run = (work: () => Promise<{ error: string | null }>) => {
    setError(null);
    if (mobile) { setDesktopOnly(true); return; } // phones and tablets cannot clock in / out or take breaks
    start(async () => {
      const r = await work();
      if (r.error) setError(r.error);
    });
  };

  // while clocked in on a desktop, closing the tab asks for confirmation (see presence.tsx)
  useEffect(() => { setWorking(clockedIn && !mobile); }, [clockedIn, mobile]);

  const big = "w-full cursor-pointer rounded-xl px-6 py-4 text-center text-white shadow-lg transition hover:brightness-110 disabled:cursor-wait disabled:opacity-60";

  return (
    <div className="w-full max-w-sm space-y-3">
      {!clockedIn ? (
        <>
          {clients.length > 1 && (
            <label className="block space-y-1.5">
              <span className="block text-center text-sm font-medium text-gray-700">Which client are you clocking in for?</span>
              <select
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                aria-label="Client to clock in for"
                className="w-full cursor-pointer rounded-xl border border-slate-300 bg-white px-4 py-3 text-base text-gray-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Select a client...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            disabled={pending || (!mobile && clients.length > 1 && !clientId)}
            onClick={() => run(() => clockInAction(token, clientId || null))}
            className={`${big} bg-gradient-to-b from-green-500 to-green-600`}
          >
            <div className="text-lg font-semibold">{pending ? "Clocking in..." : "Clock in"}</div>
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => (onBreak ? breakEndAction(token) : breakStartAction(token)))}
            className={`${big} bg-gradient-to-b from-amber-500 to-amber-600`}
          >
            <div className="flex items-center justify-center gap-2 text-lg font-semibold">
              <CoffeeIcon className="h-5 w-5" />
              {onBreak ? "End Break" : "Take a Break"}
            </div>
            {onBreak && <div className="text-xs opacity-90">BREAK since {breakSinceLabel}</div>}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => clockOutAction(token))}
            className={`${big} bg-gradient-to-b from-red-500 to-red-600`}
          >
            <div className="text-lg font-semibold">Clock out</div>
            <div className="text-xs font-medium opacity-90">{workingClientName ? `${workingClientName} · ` : ""}Working since {sinceLabel}</div>
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-center text-sm text-red-700">
          {error}
        </p>
      )}
      {desktopOnly && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setDesktopOnly(false)}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="desktop-only-title" className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 id="desktop-only-title" className="text-lg font-semibold text-gray-900">Use your desktop or laptop</h2>
            <p className="mt-2 text-sm text-gray-600">{DESKTOP_ONLY_MESSAGE}</p>
            <button type="button" autoFocus onClick={() => setDesktopOnly(false)} className="mt-5 w-full cursor-pointer rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700">Got it</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* The bell with the unread count */
export function Bell({
  token,
  unread,
  items,
}: {
  token: string;
  unread: number;
  items: { id: string; title: string; body: string | null; when: string; read: boolean }[];
}) {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(unread);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && count > 0) {
      setCount(0);
      void markNotificationsReadAction(token);
    }
  };
  return (
    <div className="relative">
      <button type="button" aria-label={`Notifications${count ? `, ${count} unread` : ""}`} onClick={toggle} className="relative cursor-pointer rounded-full p-2 text-gray-600 transition hover:bg-slate-100">
        <BellIcon className="h-6 w-6" />
        {count > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-xs font-semibold text-white">{count}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-80 max-w-[85vw] overflow-hidden rounded-2xl bg-white text-left shadow-xl ring-1 ring-slate-200">
          <div className="border-b px-4 py-3 text-sm font-semibold">Notifications</div>
          {items.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-gray-500">Nothing new</p>
          ) : (
            <ul className="max-h-80 divide-y overflow-auto">
              {items.map((n) => (
                <li key={n.id} className={`px-4 py-3 text-sm ${n.read ? "" : "bg-blue-50"}`}>
                  <div className="font-medium">{n.title}</div>
                  {n.body && <div className="text-gray-600">{n.body}</div>}
                  <div className="mt-1 text-xs text-gray-400">{n.when}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
