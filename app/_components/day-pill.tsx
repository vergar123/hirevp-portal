import { formatMinutesHHMM } from "@/lib/duration";
import type { DayLog } from "@/lib/schedule";
import { ClockIcon } from "../admin/(protected)/icons";

// The cell for one day in a time log, the same on the VP page and the client page:
// hours (HH:MM) or "No clock-out", and UNDER it PTO (paid time off) / UTO (unpaid time off) when the day is approved leave.
export function DayPill({ day }: { day: DayLog }) {
  let main = null;
  if (day.noClockOut) {
    main = <span className="rounded-full bg-red-600 px-3 py-1 text-xs font-semibold text-white" title="The entry reached 24 hours with no clock-out, so it was closed automatically (those hours are not counted)">No clock-out</span>;
  } else if (day.minutes !== null && (day.minutes > 0 || day.live)) {
    main = (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3 py-1 text-xs font-semibold tabular-nums text-white">
        {day.live ? <span className="h-2 w-2 animate-pulse rounded-full bg-white" /> : <ClockIcon className="h-3.5 w-3.5" />}
        {formatMinutesHHMM(day.minutes)}
      </span>
    );
  }
  const leave = day.leavePay ? (
    <span title={`${day.leaveHalf ? "Half day, " : ""}${day.leavePay === "UTO" ? "unpaid time off" : "paid time off"}`} className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold leading-none ${day.leavePay === "UTO" ? "bg-orange-100 text-orange-800" : "bg-emerald-100 text-emerald-800"}`}>
      {day.leaveHalf ? `½ ${day.leavePay}` : day.leavePay}
    </span>
  ) : null;
  if (!main && !leave) return <span className="text-gray-400">-</span>;
  return <div className="flex flex-col items-center gap-1">{main}{leave}</div>;
}
