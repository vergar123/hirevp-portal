"use client";

import { useEffect, useState, useTransition } from "react";
import { formatMinutesHHMM } from "@/lib/duration";
import { BellIcon, CoffeeIcon, HelpIcon } from "../../admin/(protected)/icons";
import { breakEndAction, breakStartAction, clockInAction, clockOutAction, markNotificationsReadAction } from "./actions";

/* The live clock on the left of the clock page, in the VP's own time zone */
export function LiveClock({ timezone, nowMs }: { timezone?: string; nowMs: number }) { // no time zone = the viewer's own
  const [now, setNow] = useState(nowMs);
  useEffect(() => {
    const offset = nowMs - Date.now(); // keep to the server's clock, not the VP's device clock
    const tick = () => setNow(Date.now() + offset);
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [nowMs]);
  const d = new Date(now);
  const date = new Intl.DateTimeFormat("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: timezone }).format(d);
  const time = new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true, timeZone: timezone }).format(d);
  return (
    <div className="text-center text-white">
      <div suppressHydrationWarning className="text-lg opacity-90 sm:text-xl">{date}</div>
      <div suppressHydrationWarning className="mt-3 text-5xl font-bold tabular-nums sm:text-7xl">{time}</div>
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
}: {
  token: string;
  clients: ClientChoice[];
  clockedIn: boolean;
  sinceLabel: string;
  onBreak: boolean;
  breakSinceLabel: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [clientId, setClientId] = useState<string>(clients.length === 1 ? clients[0].id : "");

  const run = (work: () => Promise<{ error: string | null }>) => {
    setError(null);
    start(async () => {
      const r = await work();
      if (r.error) setError(r.error);
    });
  };

  const big = "w-full cursor-pointer rounded-xl px-6 py-4 text-center text-white shadow-lg transition hover:brightness-110 disabled:cursor-wait disabled:opacity-60";

  return (
    <div className="w-full max-w-sm space-y-3">
      {!clockedIn ? (
        <>
          {clients.length > 1 && (
            <fieldset className="space-y-2">
              <legend className="mb-1 text-center text-sm text-gray-600">Who are you working for?</legend>
              {clients.map((c) => (
                <label key={c.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm transition ${clientId === c.id ? "border-blue-600 bg-blue-50 font-medium text-blue-800" : "border-slate-200 bg-white text-gray-700 hover:border-blue-300"}`}>
                  <input type="radio" name="client" value={c.id} checked={clientId === c.id} onChange={() => setClientId(c.id)} className="h-4 w-4 accent-blue-600" />
                  {c.name}
                </label>
              ))}
            </fieldset>
          )}
          <button
            type="button"
            disabled={pending || (clients.length > 1 && !clientId)}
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
            {onBreak && <div className="text-xs opacity-90">On a break since {breakSinceLabel}</div>}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => clockOutAction(token))}
            className={`${big} bg-gradient-to-b from-red-500 to-red-600`}
          >
            <div className="text-lg font-semibold">Clock out</div>
            <div className="text-xs font-medium opacity-90">Working since {sinceLabel}</div>
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-center text-sm text-red-700">
          {error}
        </p>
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

/* The help button in the corner */
export function HelpButton({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="fixed bottom-5 right-5 z-20">
      {open && (
        <div role="dialog" aria-label="Help" className="mb-3 w-72 rounded-2xl bg-white p-4 text-sm text-gray-700 shadow-xl ring-1 ring-slate-200">
          {text}
        </div>
      )}
      <button type="button" aria-label="Help" aria-expanded={open} onClick={() => setOpen(!open)} className="ml-auto flex h-12 w-12 cursor-pointer items-center justify-center rounded-full bg-blue-600 text-white shadow-lg transition hover:bg-blue-700">
        <HelpIcon className="h-6 w-6" />
      </button>
    </div>
  );
}
