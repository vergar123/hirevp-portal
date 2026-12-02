import Link from "next/link";
import { formatMinutesHHMM } from "@/lib/duration";
import { clockLabel, type DayLog } from "@/lib/schedule";
import type { TimeEntry } from "@/lib/data";
import { ChevronLeftIcon, ChevronRightIcon, PencilIcon } from "../../icons";
import { DayCell } from "./day-cell";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// The month view: every date shows its hours and, under it, the marks (Late, Undertime, No hours, No clock-out, PTO/UTO).
// A day that is fine has no mark. The marks come from the same rules as the week strip, so they never disagree.
export function TimeCalendar({
  month,
  weeks,
  fullDay,
  selected,
  entriesByDay,
  clientNames,
  tz,
  today,
  hrefs,
}: {
  month: string; // "YYYY-MM"
  weeks: DayLog[][];
  fullDay: number;
  selected: string;
  entriesByDay: Record<string, TimeEntry[]>;
  clientNames: Record<string, string>;
  tz: string;
  today: string; // local date of today in the VP's zone: nothing can be added in the future
  hrefs: { prev: string; next: string; thisMonth: string; day: (key: string) => string; edit: (key: string) => string };
}) {
  const [y, m] = month.split("-").map(Number);
  const selectedEntries = entriesByDay[selected] ?? [];
  const selectedLog = weeks.flat().find((d) => d.key === selected);
  const selectedLabel = new Date(Date.UTC(Number(selected.slice(0, 4)), Number(selected.slice(5, 7)) - 1, Number(selected.slice(8)))).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_16rem]">
      <div>
        <div className="mb-3 flex items-center justify-between">
          <Link href={hrefs.prev} aria-label="Previous month" className="rounded-lg p-2 text-gray-600 transition hover:bg-blue-50 hover:text-blue-700"><ChevronLeftIcon className="h-4 w-4" /></Link>
          <div className="flex items-center gap-3">
            <span className="text-lg font-semibold">{MONTH_NAMES[m - 1]} {y}</span>
            <Link href={hrefs.thisMonth} className="rounded-lg px-2 py-1 text-sm text-blue-700 transition hover:bg-blue-50">This month</Link>
          </div>
          <Link href={hrefs.next} aria-label="Next month" className="rounded-lg p-2 text-gray-600 transition hover:bg-blue-50 hover:text-blue-700"><ChevronRightIcon className="h-4 w-4" /></Link>
        </div>
        <div className="overflow-hidden rounded-xl border border-slate-200">
          <div className="grid grid-cols-7 bg-slate-50 text-center text-sm font-semibold text-gray-700">
            {DAY_NAMES.map((n) => <div key={n} className="py-2">{n}</div>)}
          </div>
          <div className="grid grid-cols-7">
            {weeks.flat().map((d) => {
              const inMonth = Number(d.key.slice(5, 7)) === m;
              return (
                <Link
                  key={d.key}
                  href={hrefs.day(d.key)}
                  aria-label={`${d.key}${d.key === selected ? ", selected" : ""}`}
                  className={`flex min-h-24 flex-col gap-1 border-l border-t border-slate-200 p-1.5 transition hover:bg-blue-50 ${inMonth ? "bg-white" : "bg-slate-50"} ${d.key === selected ? "outline outline-2 -outline-offset-2 outline-blue-500" : ""}`}
                >
                  <span className={d.isToday ? "flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white" : `px-1 text-sm ${inMonth ? "font-medium text-gray-800" : "text-gray-500"}`}>{d.day}</span>
                  <DayCell day={d} fullDay={fullDay} compact />
                </Link>
              );
            })}
          </div>
        </div>
        <p className="mt-2 text-xs text-gray-600">Orange = undertime · Red = no hours or no clock-out · Late = clocked in after the shift start · no mark = a good day · PTO / UTO = paid / unpaid time off</p>
      </div>

      <aside className="space-y-3">
        <h3 className="text-sm font-semibold">{selectedLabel}</h3>
        {selectedLog && <DayCell day={selectedLog} fullDay={fullDay} />}
        {selectedEntries.length === 0 ? (
          <p className="text-sm text-gray-600">No time entries for this date.</p>
        ) : (
          <ul className="space-y-2">
            {selectedEntries.map((e) => {
              const mins = e.clockOut ? Math.round((new Date(e.clockOut).getTime() - new Date(e.clockIn).getTime()) / 60000) : null;
              return (
                <li key={e.id} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                  <div className="font-medium tabular-nums">{clockLabel(new Date(e.clockIn), tz)} - {e.clockOut ? clockLabel(new Date(e.clockOut), tz) : "working"}</div>
                  <div className="text-xs text-gray-600">{mins !== null && !e.noClockOut ? formatMinutesHHMM(mins) : e.noClockOut ? "No clock-out" : "Still working"}{e.clientId && clientNames[e.clientId] ? ` · ${clientNames[e.clientId]}` : ""}{e.breaks.length ? ` · ${e.breaks.length} break${e.breaks.length > 1 ? "s" : ""}` : ""}</div>
                  {e.editedAt && <div className="mt-1 text-[11px] font-semibold text-purple-700">{e.addedByAdmin ? "Added" : "Edited"}{e.editedByName ? ` by ${e.editedByName}` : ""}</div>}
                </li>
              );
            })}
          </ul>
        )}
        {selected <= today && (
          <Link href={hrefs.edit(selected)} className="inline-flex items-center gap-2 rounded-lg border border-blue-600 bg-white px-3 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-50">
            <PencilIcon className="h-4 w-4" /> Edit entries
          </Link>
        )}
      </aside>
    </div>
  );
}
