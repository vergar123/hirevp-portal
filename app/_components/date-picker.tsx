"use client";

import { useEffect, useId, useRef, useState } from "react";

/* ==========================================================================
   A small date picker that shows "December 3rd, 2026" instead of the browser's mm/dd/yyyy.
   Why not <input type="date">: the browser decides its text format (from the OS language) and a page cannot change it.
   Why not a library (react-day-picker etc.): one month grid is ~100 lines and this adds no dependency to audit.
   The value is always an ISO "YYYY-MM-DD" string, so nothing changes in what is sent to the server.
   ========================================================================== */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n: number) => String(n).padStart(2, "0");
const key = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10 > 3 ? 0 : n % 10] ?? "th"}`;
}

// "2026-12-03" -> "December 3rd, 2026"
export function longDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return "";
  return `${MONTHS[Number(m[2]) - 1]} ${ordinal(Number(m[3]))}, ${m[1]}`;
}

export function DatePicker({
  id,
  value,
  onChange,
  min,
  placeholder = "Select a date",
  invalid = false,
}: {
  id?: string;
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  placeholder?: string;
  invalid?: boolean;
}) {
  const auto = useId();
  const btnId = id ?? auto;
  const [open, setOpen] = useState(false);
  const base = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null; // an empty field opens on the current month
  const [view, setView] = useState<{ y: number; m: number }>(() => {
    const d = base ? base.split("-").map(Number) : null;
    return d ? { y: d[0], m: d[1] - 1 } : { y: new Date().getFullYear(), m: new Date().getMonth() };
  });
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  const first = new Date(view.y, view.m, 1).getDay(); // 0 = Sunday
  const count = new Date(view.y, view.m + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
  const shift = (by: number) => setView((v) => { const d = new Date(v.y, v.m + by, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const today = new Date();
  const todayKey = key(today.getFullYear(), today.getMonth(), today.getDate());

  function toggle() {
    if (!open && base) { const [y, m] = base.split("-").map(Number); setView({ y, m: m - 1 }); }
    setOpen((o) => !o);
  }

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        id={btnId}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggle}
        className={`w-full cursor-pointer rounded-xl border px-4 py-3 text-left text-sm outline-none transition hover:border-blue-600 hover:bg-blue-600 hover:text-white focus-visible:ring-2 focus-visible:ring-blue-200 ${
          open ? "border-blue-600 bg-blue-600 text-white" : invalid ? "border-red-400 bg-white" : "border-slate-200 bg-white"
        } ${!value && !open ? "text-gray-400" : ""}`}
      >
        {value ? longDate(value) : placeholder}
      </button>
      {open && (
        <div role="dialog" aria-label="Choose a date" className="absolute left-0 z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-3 shadow-xl">
          <div className="mb-2 flex items-center justify-between">
            <button type="button" onClick={() => shift(-1)} aria-label="Previous month" className="h-8 w-8 cursor-pointer rounded-lg text-gray-600 hover:bg-blue-600 hover:text-white">&lsaquo;</button>
            <div className="text-sm font-semibold">{MONTHS[view.m]} {view.y}</div>
            <button type="button" onClick={() => shift(1)} aria-label="Next month" className="h-8 w-8 cursor-pointer rounded-lg text-gray-600 hover:bg-blue-600 hover:text-white">&rsaquo;</button>
          </div>
          <div className="grid grid-cols-7 text-center text-[11px] font-medium text-gray-400">
            {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => <div key={d} className="py-1">{d}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center text-sm">
            {cells.map((d, i) => {
              if (d === null) return <div key={`e${i}`} />;
              const k = key(view.y, view.m, d);
              const disabled = Boolean(min) && k < (min as string);
              const selected = k === value;
              return (
                <button
                  key={k}
                  type="button"
                  disabled={disabled}
                  onClick={() => { onChange(k); setOpen(false); }}
                  aria-pressed={selected}
                  className={`h-9 rounded-lg tabular-nums transition ${
                    selected ? "bg-blue-600 font-semibold text-white" : disabled ? "cursor-not-allowed text-gray-300" : `cursor-pointer hover:bg-blue-600 hover:text-white ${k === todayKey ? "font-semibold text-blue-700 ring-1 ring-blue-300" : ""}`
                  }`}
                >
                  {d}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
