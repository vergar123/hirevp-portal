import { clientSchedulesOf, scheduleOf, type VpOverview } from "./vp-api";
import { hasSchedule, windowsAround } from "./schedule";

// The break is 1 hour: when an open break reaches this, the alarm rings until the VP ends the break (or stops the alarm).
export const BREAK_ALARM_MINUTES = 60;

const HOUR = 3_600_000;

export type AlarmInfo = {
  now: string; // the server's clock (ISO), so the alarm is right even if the computer's clock is off
  breakDueAt: string | null; // the open break started + 1 hour
  breakKey: string | null;
  shiftEndAt: string | null; // end of the shift the open session belongs to (null: flexible / no schedule / not clocked in)
  shiftKey: string | null;
};

// What the alarms need, computed on the server from the VP's overview.
export function alarmInfo(o: VpOverview): AlarmInfo {
  const out: AlarmInfo = { now: o.now, breakDueAt: null, breakKey: null, shiftEndAt: null, shiftKey: null };
  if (o.open_break) {
    out.breakDueAt = new Date(new Date(o.open_break.started_at).getTime() + BREAK_ALARM_MINUTES * 60_000).toISOString();
    out.breakKey = `break:${o.open_break.started_at}`;
  }
  const s = o.open_session;
  if (s) {
    const clockIn = new Date(s.clock_in_at);
    const list = clientSchedulesOf(o);
    const schedule = (list.find((x) => x.clientId === s.client_id) ?? list[0])?.schedule ?? scheduleOf(o.vp);
    if (!schedule.flexible && hasSchedule(schedule)) {
      // the shift this clock-in belongs to: it started (or starts within 3 hours of the clock-in) and has not ended at clock-in
      const w = windowsAround(schedule, clockIn, 2, 2).find((x) => clockIn.getTime() >= x.start.getTime() - 3 * HOUR && clockIn.getTime() < x.end.getTime());
      if (w) {
        out.shiftEndAt = w.end.toISOString();
        out.shiftKey = `shift:${s.id}:${w.end.toISOString()}`;
      }
    }
  }
  return out;
}
