"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatMinutesHHMM } from "@/lib/duration";
import { addDaysKey, clockLabel, dateKeyOf, localParts, parseDateKey, zonedToInstant } from "@/lib/schedule";
import type { TimeEntry } from "@/lib/data";
import { PencilIcon, PlusIcon, TrashIcon } from "../../icons";
import { saveEntriesAction, type EntryEdit } from "./entry-actions";

type ClientOption = { id: string; name: string };

type Row = {
  key: string;
  id: string | null; // null = new
  origIn: string | null; // the saved values (ISO), so an untouched time is sent back exactly as it was
  origOut: string | null;
  origClient: string | null;
  inDate: string; // YYYY-MM-DD, in the VP's time zone
  inTime: string; // HH:MM
  outTime: string; // HH:MM, "" = still working
  clientId: string;
  removed: boolean;
  entry: TimeEntry | null;
};

const pad = (n: number) => String(n).padStart(2, "0");
const FIELD = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-500 disabled:bg-slate-100";

function parts(iso: string, tz: string) {
  const p = localParts(new Date(iso), tz);
  return { date: dateKeyOf(p), time: `${pad(p.h)}:${pad(p.mi)}` };
}

function instant(dateKey: string, time: string, tz: string): Date | null {
  const d = parseDateKey(dateKey);
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !m) return null;
  return zonedToInstant(d.y, d.m, d.d, Number(m[1]), Number(m[2]), tz);
}

// The clock-out has no date of its own: it is the same day, or the next day when it is not later than the clock-in
const outDateOf = (r: Row) => (r.outTime <= r.inTime ? addDaysKey(r.inDate, 1) : r.inDate);

function niceDate(key: string): string {
  const d = parseDateKey(key);
  return d ? new Date(Date.UTC(d.y, d.m - 1, d.d)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) : key;
}

// The client is shown as a locked text box with a pen beside it. Click the box (or the pen) and it turns into a dropdown.
function ClientPicker({ value, options, onChange }: { value: string; options: ClientOption[]; onChange: (id: string) => void }) {
  const [editing, setEditing] = useState(false);
  const select = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (!editing) return;
    select.current?.focus();
    try { select.current?.showPicker(); } catch { /* the browser opens it on the next click instead */ }
  }, [editing]);

  if (editing) {
    return (
      <select ref={select} aria-label="Client" value={value} onChange={(ev) => { onChange(ev.target.value); setEditing(false); }} onBlur={() => setEditing(false)} className={FIELD}>
        <option value="">No client</option>
        {options.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <input readOnly tabIndex={-1} aria-label="Client" value={options.find((c) => c.id === value)?.name ?? "No client"} onClick={() => setEditing(true)} title="Click to change the client" className={`${FIELD} cursor-pointer bg-slate-100 text-gray-700`} />
      <button type="button" aria-label="Change client" title="Change client" onClick={() => setEditing(true)} className="cursor-pointer rounded-lg border border-slate-300 bg-white p-2.5 text-gray-600 transition hover:border-blue-600 hover:text-blue-600">
        <PencilIcon className="h-4 w-4" />
      </button>
    </div>
  );
}

export function EntriesForm({
  vpId,
  tz,
  dayKey,
  entries,
  clients,
  defaultIn,
  defaultOut,
  closeHref,
}: {
  vpId: string;
  tz: string;
  dayKey: string;
  entries: TimeEntry[];
  clients: ClientOption[];
  defaultIn: string; // "HH:MM" for a new entry (the VP's shift start)
  defaultOut: string;
  closeHref: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [seq, setSeq] = useState(0);

  // keep a client that is no longer in the VP's list, so saving never silently clears it
  const options = [...clients];
  for (const e of entries) if (e.clientId && !options.some((c) => c.id === e.clientId)) options.push({ id: e.clientId, name: "Another client" });

  const [rows, setRows] = useState<Row[]>(() =>
    entries.map((e) => {
      const i = parts(e.clockIn, tz);
      return { key: e.id, id: e.id, origIn: e.clockIn, origOut: e.clockOut, origClient: e.clientId, inDate: i.date, inTime: i.time, outTime: e.clockOut ? parts(e.clockOut, tz).time : "", clientId: e.clientId ?? "", removed: false, entry: e };
    })
  );

  const update = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const addRow = () => {
    setSeq((n) => n + 1);
    setRows((rs) => [...rs, { key: `new-${seq}`, id: null, origIn: null, origOut: null, origClient: null, inDate: dayKey, inTime: defaultIn, outTime: defaultOut, clientId: clients.length === 1 ? clients[0].id : "", removed: false, entry: null }]);
  };

  const minutesOf = (r: Row): number | null => {
    const a = instant(r.inDate, r.inTime, tz);
    const b = r.outTime ? instant(outDateOf(r), r.outTime, tz) : null;
    return a && b ? Math.max(0, Math.round((b.getTime() - a.getTime()) / 60000)) : null;
  };
  const visible = rows.filter((r) => !r.removed);
  const total = visible.reduce((sum, r) => sum + (minutesOf(r) ?? 0), 0);

  const save = () => {
    setError(null);
    const edits: EntryEdit[] = [];
    for (const r of rows) {
      if (r.removed) {
        if (r.id) edits.push({ id: r.id, remove: true });
        continue;
      }
      const inI = instant(r.inDate, r.inTime, tz);
      if (!inI) return setError("Enter the clock-in time.");
      if (!r.outTime && !(r.id && r.origOut === null)) return setError("Enter the clock-out time.");
      const outI = r.outTime ? instant(outDateOf(r), r.outTime, tz) : null;
      // untouched times go back exactly as they were saved (a change of seconds is not an edit)
      const sameIn = r.origIn !== null && parts(r.origIn, tz).date === r.inDate && parts(r.origIn, tz).time === r.inTime;
      const sameOut = r.origOut !== null && r.outTime !== "" && parts(r.origOut, tz).time === r.outTime && parts(r.origOut, tz).date === outDateOf(r);
      const clockIn = sameIn ? r.origIn! : inI.toISOString();
      const clockOut = r.outTime ? (sameOut ? r.origOut! : outI!.toISOString()) : null;
      const clientId = r.clientId || null;
      if (r.id && sameIn && (sameOut || (!r.outTime && r.origOut === null)) && clientId === r.origClient) continue; // nothing changed
      edits.push({ id: r.id, clockIn, clockOut, clientId });
    }
    if (edits.length === 0) return router.replace(closeHref);
    start(async () => {
      try {
        const res = await saveEntriesAction(vpId, edits, reason);
        if (res.error) return setError(res.error);
        router.replace(closeHref);
        router.refresh();
      } catch {
        setError("Could not reach the server. Check your connection and try again.");
      }
    });
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-gray-600">Times are in the VP&apos;s time zone ({tz.replace("_", " ")}), the same zone as their shift.</p>

      <div className="max-h-[55vh] space-y-3 overflow-y-auto pr-1">
        {visible.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-gray-600">No entries for this day. Use &quot;Add Entry&quot; to add the missing hours.</p>}
        {rows.map((r, idx) => {
          if (r.removed) {
            return (
              <div key={r.key} className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                <span>Entry {idx + 1} will be deleted when you save.</span>
                <button type="button" onClick={() => update(r.key, { removed: false })} className="cursor-pointer font-semibold underline">Undo</button>
              </div>
            );
          }
          const mins = minutesOf(r);
          const nextDay = r.outTime !== "" && r.outTime <= r.inTime;
          const e = r.entry;
          return (
            <div key={r.key} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="font-semibold">Entry {idx + 1}{!r.id && <span className="ml-2 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">NEW</span>}</span>
                <div className="flex items-center gap-3">
                  <span className="text-sm tabular-nums text-gray-700">{mins === null ? (r.id && !r.origOut ? "Still working" : "--:--") : formatMinutesHHMM(mins)}</span>
                  <button type="button" aria-label={`Delete entry ${idx + 1}`} onClick={() => (r.id ? update(r.key, { removed: true }) : setRows((rs) => rs.filter((x) => x.key !== r.key)))} className="cursor-pointer rounded-lg border border-red-300 bg-white p-2 text-red-600 transition hover:bg-red-50">
                    <TrashIcon className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block text-sm">
                  <span className="mb-1 block font-medium text-gray-700">Clock-in date</span>
                  <input type="date" value={r.inDate} onChange={(ev) => update(r.key, { inDate: ev.target.value })} className={FIELD} />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block font-medium text-gray-700">Clock-in time</span>
                  <input type="time" value={r.inTime} onChange={(ev) => update(r.key, { inTime: ev.target.value })} className={FIELD} />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block font-medium text-gray-700">Clock-out time</span>
                  <input type="time" value={r.outTime} onChange={(ev) => update(r.key, { outTime: ev.target.value })} className={FIELD} />
                  {r.id && !r.origOut && !r.outTime && <span className="mt-1 block text-xs text-green-700">Still clocked in. Fill this to clock them out.</span>}
                  {nextDay && <span className="mt-1 block rounded bg-orange-50 px-2 py-1 text-xs text-orange-800">Next day ({niceDate(outDateOf(r))})</span>}
                </label>
              </div>
              {options.length > 0 && (
                <div className="mt-3 text-sm">
                  <span className="mb-1 block font-medium text-gray-700">Client</span>
                  <ClientPicker value={r.clientId} options={options} onChange={(id) => update(r.key, { clientId: id })} />
                </div>
              )}
              {e && e.breaks.length > 0 && (
                <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <div className="font-semibold">Breaks ({e.breaks.length}) <span className="font-normal">· kept as recorded; they do not change the hours</span></div>
                  {e.breaks.map((b, i) => (
                    <div key={i}>{clockLabel(new Date(b.startedAt), tz)} - {b.endedAt ? clockLabel(new Date(b.endedAt), tz) : "ongoing"}</div>
                  ))}
                </div>
              )}
              {e?.noClockOut && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">The VP did not clock out and the system closed this entry at 24 hours. Set the real clock-out time and the mark goes away.</p>}
              {e?.editedAt && e.originalClockIn && (
                <p className="mt-3 text-xs text-gray-600">
                  Edited{e.editedByName ? ` by ${e.editedByName}` : ""}. The VP&apos;s own clock said {clockLabel(new Date(e.originalClockIn), tz)} - {e.originalClockOut ? clockLabel(new Date(e.originalClockOut), tz) : "still working"}.
                </p>
              )}
              {e?.addedByAdmin && <p className="mt-3 text-xs text-gray-600">Added by an admin{e.editedByName ? ` (${e.editedByName})` : ""}.</p>}
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between border-t border-slate-200 pt-4">
        <button type="button" onClick={addRow} className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-blue-600 bg-white px-4 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-50">
          <PlusIcon className="h-4 w-4" /> Add Entry
        </button>
        <div className="text-right">
          <div className="text-xs text-gray-600">Total Hours</div>
          <div className="text-xl font-semibold tabular-nums">{formatMinutesHHMM(total)}</div>
        </div>
      </div>

      <label className="block text-sm">
        <span className="mb-1 block font-medium text-gray-700">Note (optional, saved in the change history)</span>
        <input value={reason} onChange={(ev) => setReason(ev.target.value)} maxLength={300} placeholder="e.g. VP forgot to clock out" className={FIELD} />
      </label>

      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="flex justify-end gap-2">
        <button type="button" disabled={pending} onClick={() => router.replace(closeHref)} className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-slate-50 disabled:opacity-60">Cancel</button>
        <button type="button" disabled={pending} onClick={save} className="cursor-pointer rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-wait disabled:opacity-60">{pending ? "Saving..." : "Save All Changes"}</button>
      </div>
    </div>
  );
}
