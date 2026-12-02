"use client";

import { useEffect, useState, useTransition } from "react";
import { BellIcon, CalendarIcon } from "@/app/admin/(protected)/icons";
import { decideLeaveAsClientAction, markClientNotificationsReadAction } from "./actions";

/* A time like "9:28 PM" in the VIEWER's own time zone (a client can be anywhere, and we do not store their zone) */
export function LocalTime({ iso }: { iso: string }) {
  const [text, setText] = useState("");
  useEffect(() => {
    setText(new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
  }, [iso]);
  return <span suppressHydrationWarning>{text || "..."}</span>;
}

/* The bell with the unread count */
export function ClientBell({
  token,
  unread,
  items,
}: {
  token: string;
  unread: number;
  items: { id: string; title: string; body: string | null; iso: string; read: boolean }[];
}) {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(unread);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && count > 0) {
      setCount(0);
      void markClientNotificationsReadAction(token);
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
                  <div className="mt-1 text-xs text-gray-400">{new Date(n.iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export type PendingItem = { id: string; vpName: string; range: string; days: number; typeName: string; note: string | null; payByClient?: boolean };

const NAME_KEY = "hirevp-approver-name"; // remembered in this browser only, so a client types their name once

/* "1 pending time off request": Approve / Deny, asking who is deciding */
export function DecideBox({ token, items }: { token: string; items: PendingItem[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [approve, setApprove] = useState(true);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [pay, setPay] = useState<"" | "paid" | "unpaid">("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    try {
      const saved = localStorage.getItem(NAME_KEY);
      if (saved) setName(saved);
    } catch {
      /* storage can be blocked: the name is simply not remembered */
    }
  }, []);

  if (items.length === 0) return null;

  const begin = (id: string, wantsApprove: boolean) => {
    setOpenId(id);
    setApprove(wantsApprove);
    setError(null);
    setNote("");
    setPay("");
  };
  const confirm = (id: string, payByClient: boolean) => {
    setError(null);
    if (approve && payByClient && !pay) return setError("Please choose Paid or Unpaid for this birthday leave.");
    start(async () => {
      const r = await decideLeaveAsClientAction(token, id, approve, name, note, approve && payByClient ? pay : null);
      if (r.error) return setError(r.error);
      try {
        localStorage.setItem(NAME_KEY, name.trim());
      } catch {
        /* ignore */
      }
      setOpenId(null);
    });
  };

  const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500";

  return (
    <section aria-label="Pending time off requests" className="rounded-2xl border border-orange-200 bg-orange-50 p-5">
      <h2 className="flex items-center gap-2 font-semibold text-orange-800">
        <CalendarIcon className="h-5 w-5" />
        {items.length} pending time off request{items.length > 1 ? "s" : ""}
      </h2>
      <ul className="mt-3 space-y-3">
        {items.map((r) => (
          <li key={r.id} className="rounded-xl bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 text-sm">
                <div className="font-medium">{r.vpName}</div>
                <div className="text-gray-600">{r.range} &bull; {r.days} day{r.days > 1 ? "s" : ""}</div>
                <span className="mt-1 inline-block rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700">{r.typeName}</span>
                {r.note && <div className="mt-2 max-w-md text-xs text-gray-500">&ldquo;{r.note}&rdquo;</div>}
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => begin(r.id, false)} className="cursor-pointer rounded-lg border border-red-300 bg-white px-4 py-1.5 text-sm font-medium text-red-700 transition hover:bg-red-50">Deny</button>
                <button type="button" onClick={() => begin(r.id, true)} className="cursor-pointer rounded-lg bg-green-600 px-4 py-1.5 text-sm font-medium text-white transition hover:bg-green-700">Approve</button>
              </div>
            </div>

            {openId === r.id && (
              <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                <div className="text-sm font-medium">{approve ? "Approve" : "Deny"} this request</div>
                {approve && r.payByClient && (
                  <fieldset className="rounded-xl bg-blue-50 p-3">
                    <legend className="px-1 text-xs font-semibold text-blue-900">Birthday leave: will it be paid or unpaid?</legend>
                    <div className="mt-1 flex gap-4 text-sm">
                      <label className="flex cursor-pointer items-center gap-2"><input type="radio" name={`pay-${r.id}`} checked={pay === "paid"} onChange={() => setPay("paid")} className="h-4 w-4 accent-blue-600" /> Paid</label>
                      <label className="flex cursor-pointer items-center gap-2"><input type="radio" name={`pay-${r.id}`} checked={pay === "unpaid"} onChange={() => setPay("unpaid")} className="h-4 w-4 accent-blue-600" /> Unpaid</label>
                    </div>
                  </fieldset>
                )}
                <div>
                  <label htmlFor={`name-${r.id}`} className="mb-1 block text-xs font-medium text-gray-600">Your name (shown on the request)</label>
                  <input id={`name-${r.id}`} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoComplete="name" className={field} />
                </div>
                <div>
                  <label htmlFor={`note-${r.id}`} className="mb-1 block text-xs font-medium text-gray-600">Note (optional)</label>
                  <input id={`note-${r.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} className={field} />
                </div>
                {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={pending || name.trim() === ""}
                    onClick={() => confirm(r.id, Boolean(r.payByClient))}
                    className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-medium text-white transition disabled:cursor-not-allowed disabled:opacity-50 ${approve ? "bg-green-600 hover:bg-green-700" : "bg-red-600 hover:bg-red-700"}`}
                  >
                    {pending ? "Saving..." : `Confirm ${approve ? "approval" : "denial"}`}
                  </button>
                  <button type="button" onClick={() => setOpenId(null)} className="cursor-pointer rounded-lg px-4 py-2 text-sm text-gray-600 transition hover:bg-slate-100">Cancel</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
