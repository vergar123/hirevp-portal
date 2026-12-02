import { formatMinutesHHMM } from "@/lib/duration";
import type { DayLog } from "@/lib/schedule";
import { formatMinutes } from "@/lib/whatsapp";
import { ClockIcon } from "../../icons";

/* ==========================================================================
   One day of the time log (the week strip and the calendar use the same cell, so the marks are always the same).
   The marks are computed from the clock-in records every time: when an admin corrects the times and they are fine,
   the Late / Undertime marks go away by themselves; when they are not, the marks stay.
   ========================================================================== */

export type DayState = "ok" | "undertime" | "nohours" | "noclockout";

// Undertime = a finished day with fewer minutes than the VP's own scheduled shift (8:00 for a standard shift)
export function dayState(day: DayLog, fullDayMinutes: number): DayState {
  if (day.noClockOut) return "noclockout";
  if (day.minutes === null || day.live) return "ok"; // a shift still in progress isn't judged yet
  if (!(day.minutes > 0)) return "nohours"; // 00:00 = nothing logged
  return day.minutes < fullDayMinutes ? "undertime" : "ok";
}

// 8 -> "8 mins", 1 -> "1 min", 75 -> "1h 15m"
export function lateLabel(minutes: number): string {
  if (minutes >= 60) return formatMinutes(minutes);
  return `${minutes} ${minutes === 1 ? "min" : "mins"}`;
}

const PILL_COLOR: Record<DayState, string> = {
  ok: "bg-blue-600",
  undertime: "bg-orange-500",
  nohours: "bg-red-600",
  noclockout: "bg-red-600",
};

export function DayCell({ day, fullDay, compact = false }: { day: DayLog; fullDay: number; compact?: boolean }) {
  const state = dayState(day, fullDay);
  const short = day.minutes !== null ? fullDay - day.minutes : 0;
  const title =
    state === "undertime"
      ? `Undertime: ${formatMinutesHHMM(short)} short of a full ${formatMinutesHHMM(fullDay)} day`
      : state === "nohours"
        ? "No hours logged"
        : state === "noclockout"
          ? "No clock-out: the entry reached 24 hours and was closed automatically (those hours are not counted)"
          : undefined;
  const chip = compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[10px]";
  return (
    <div className="flex flex-col items-center justify-center gap-1">
      {day.minutes === null ? (
        day.leavePay || compact ? null : <span className="text-gray-400">-</span>
      ) : (
        <>
          <span
            title={title}
            className={`inline-flex items-center gap-1.5 rounded-full font-semibold tabular-nums text-white ${compact ? "px-2 py-0.5 text-[11px]" : "px-3 py-1 text-xs"} ${PILL_COLOR[state]}`}
          >
            {day.live ? <span className="h-2 w-2 animate-pulse rounded-full bg-white" /> : <ClockIcon className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} />}
            {formatMinutesHHMM(day.minutes)}
          </span>
          {day.live && <span className={`rounded-full bg-green-100 font-semibold leading-none text-green-700 ${chip}`}>Working</span>}
          {state === "undertime" && <span className={`rounded-full bg-orange-100 font-semibold leading-none text-orange-700 ${chip}`}>Undertime</span>}
          {state === "nohours" && <span className={`rounded-full bg-red-100 font-semibold leading-none text-red-700 ${chip}`}>No hours</span>}
          {state === "noclockout" && <span className={`rounded-full bg-red-100 font-semibold leading-none text-red-700 ${chip}`}>No clock-out</span>}
          {day.lateMinutes > 0 && (
            <span title={`Clocked in ${lateLabel(day.lateMinutes)} late`} className={`rounded-full bg-red-100 font-semibold leading-none text-red-700 ${chip}`}>
              Late {lateLabel(day.lateMinutes)}
            </span>
          )}
        </>
      )}
      {day.leavePay && (
        <span
          title={`${day.leaveHalf ? "Half day, " : ""}${day.leavePay === "UTO" ? "unpaid time off" : "paid time off"}`}
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold leading-none ${day.leavePay === "UTO" ? "bg-orange-100 text-orange-800" : "bg-emerald-100 text-emerald-800"}`}
        >
          {day.leaveHalf ? `½ ${day.leavePay}` : day.leavePay}
        </span>
      )}
    </div>
  );
}
