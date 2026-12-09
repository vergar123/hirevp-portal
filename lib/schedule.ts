// The schedule engine: a VP's shift + their real clock-in records + the current time
// -> status, hours, late minutes and the weekly time log.
// Pure functions (no database, no clock of its own), so every rule is testable.

import {
  DEFAULT_SHIFT_MINUTES,
  DONE_WINDOW_MINUTES,
  DAY_STARTS_AT_HOUR,
  EARLY_CLOCK_IN_MINUTES,
  LATE_GRACE_MINUTES,
  STALE_SESSION_HOURS,
} from "./attendance-rules";

const MIN = 60_000;
const HOUR = 3_600_000;

/* ==========================================================================
   Types
   ========================================================================== */

export type VpSchedule = {
  timezone: string; // IANA name, e.g. "Asia/Manila"
  workDays: number[]; // ISO weekdays (1 = Mon ... 7 = Sun) on which a shift STARTS
  shiftStart: string | null; // "HH:MM" or "HH:MM:SS", wall-clock in the VP's time zone
  shiftEnd: string | null;
  flexible?: boolean; // no fixed shift: clock in any time, never late or absent
};

export type Session = { id?: string; clockIn: Date; clockOut: Date | null; clientId?: string | null; noClockOut?: boolean }; // noClockOut: closed by the system at the 24-hour cap

export type VpKind = "overdue" | "late" | "ontime" | "soon" | "done" | "stale" | "unscheduled" | "flexible" | "leave";

export type VpStatus = {
  kind: VpKind;
  shift: string; // shift start label in the display time zone, e.g. "9PM"
  window: string; // e.g. "9PM-5AM"
  lateMinutes?: number;
  hoursToday: number; // hours worked in the current / most recent shift
  since?: string; // first clock-in of the shift, e.g. "9:08 PM"
  shiftMinutes: number; // the VP's scheduled shift length (full-day measure)
  onBreak?: boolean; // clocked in and currently on a break
  clientId?: string | null; // the client chosen at clock-in (working kinds only)
  scheduleClientId?: string | null; // whose schedule this status is about (VPs with several clients)
  perClient?: { clientId: string; kind: VpKind; window: string }[]; // each client's own status (VPs with several clients)
};

export type ShiftWindow = { dateKey: string; start: Date; end: Date };

export type DayLog = {
  key: string; // local date "YYYY-MM-DD" in the VP's time zone
  dow: number; // 0 = Sunday
  day: number;
  minutes: number | null; // null = nothing to show for this day
  lateMinutes: number;
  live: boolean; // still clocked in right now
  noClockOut: boolean; // an entry with no (valid) clock-out
  leave: boolean; // approved time off on this day
  leavePay: "PTO" | "UTO" | null; // PTO = paid time off, UTO = unpaid time off
  leaveHalf: boolean; // the time off on this day is a half day (the VP still works the other 4 hours)
  isToday: boolean;
};

// Approved time off, date -> "PTO" (paid) or "UTO" (unpaid). A birthday leave the client has not marked yet counts as PTO.
export function expandLeavePay(
  requests: { start_date: string; end_date: string; status: string; pay_kind?: string | null; pay_label?: string | null }[],
  workDays: number[]
): Map<string, "PTO" | "UTO"> {
  const out = new Map<string, "PTO" | "UTO">();
  for (const r of requests) {
    if (r.status !== "approved") continue;
    const label: "PTO" | "UTO" = r.pay_kind === "unpaid" || r.pay_label === "UTO" ? "UTO" : "PTO";
    let key = r.start_date;
    for (let i = 0; i < 70 && key <= r.end_date; i++) {
      const iso = ((dayOfWeekKey(key) + 6) % 7) + 1;
      if (workDays.includes(iso)) out.set(key, label);
      key = addDaysKey(key, 1);
    }
  }
  return out;
}

// Dates of APPROVED half days (the VP still works 4 hours that day)
export function expandHalfDates(requests: { start_date: string; status: string; half_day?: boolean }[]): Set<string> {
  const out = new Set<string>();
  for (const r of requests) if (r.status === "approved" && r.half_day) out.add(r.start_date);
  return out;
}

// Dates (YYYY-MM-DD) covered by APPROVED full-day time off, counting only the days the VP is scheduled to work.
// A half day is NOT here: that day is still a working day (it is judged normally and shows Undertime); see expandHalfDates.
export function expandLeaveDates(
  requests: { start_date: string; end_date: string; status: string; half_day?: boolean }[],
  workDays: number[]
): Set<string> {
  const out = new Set<string>();
  for (const r of requests) {
    if (r.status !== "approved" || r.half_day) continue;
    let key = r.start_date;
    for (let i = 0; i < 70 && key <= r.end_date; i++) {
      const iso = ((dayOfWeekKey(key) + 6) % 7) + 1;
      if (workDays.includes(iso)) out.add(key);
      key = addDaysKey(key, 1);
    }
  }
  return out;
}

/* ==========================================================================
   Time zone helpers (Intl only, no library)
   ========================================================================== */

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function dtf(tz: string): Intl.DateTimeFormat {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    dtfCache.set(tz, f);
  }
  return f;
}

export type LocalParts = { y: number; m: number; d: number; h: number; mi: number; s: number };

export function localParts(instant: Date, tz: string): LocalParts {
  const parts = dtf(tz).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour") % 24, mi: get("minute"), s: get("second") };
}

function offsetMs(instant: Date, tz: string): number {
  const p = localParts(instant, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

// "9:00 on this date in this time zone" -> the real instant.
// In a daylight-saving gap the time moves forward; when it happens twice, the first one wins.
export function zonedToInstant(y: number, m: number, d: number, h: number, mi: number, tz: string): Date {
  const guess = Date.UTC(y, m - 1, d, h, mi, 0);
  const o1 = offsetMs(new Date(guess), tz);
  const t1 = guess - o1;
  const o2 = offsetMs(new Date(t1), tz);
  const t2 = guess - o2;
  const matches = (t: number) => {
    const p = localParts(new Date(t), tz);
    return p.y === y && p.m === m && p.d === d && p.h === h && p.mi === mi;
  };
  const ok = [t1, t2].filter(matches);
  // In a gap (that local time never happens) move forward: use the offset from before the change
  return new Date(ok.length ? Math.min(...ok) : guess - Math.min(o1, o2));
}

const pad = (n: number) => String(n).padStart(2, "0");
export const dateKeyOf = (p: { y: number; m: number; d: number }) => `${p.y}-${pad(p.m)}-${pad(p.d)}`;

export function parseDateKey(key: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (y < 2000 || y > 2100) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return { y, m, d };
}

export function addDaysKey(key: string, n: number): string {
  const p = parseDateKey(key);
  if (!p) return key;
  const t = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
  return dateKeyOf({ y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() });
}

// 0 = Sunday ... 6 = Saturday
export function dayOfWeekKey(key: string): number {
  const p = parseDateKey(key);
  return p ? new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay() : 0;
}

// Weeks run Sunday to Saturday
export const weekStartKey = (key: string) => addDaysKey(key, -dayOfWeekKey(key));

export function localDateKey(instant: Date, tz: string): string {
  return dateKeyOf(localParts(instant, tz));
}

// The work day of a clock-in that is not part of any shift: the day starts at DAY_STARTS_AT_HOUR (4 AM), so 12:00-3:59 AM is still the day before
export function workDayKey(instant: Date, tz: string): string {
  return localDateKey(new Date(instant.getTime() - DAY_STARTS_AT_HOUR * 3_600_000), tz);
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/* ==========================================================================
   Labels (always in the display time zone)
   ========================================================================== */

// 9PM, 9:30PM, 12AM
export function hourLabel(instant: Date, tz: string): string {
  const p = localParts(instant, tz);
  const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  return `${h12}${p.mi ? ":" + pad(p.mi) : ""}${p.h < 12 ? "AM" : "PM"}`;
}

// 9:08 PM
export function clockLabel(instant: Date, tz: string): string {
  const p = localParts(instant, tz);
  const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  return `${h12}:${pad(p.mi)} ${p.h < 12 ? "AM" : "PM"}`;
}

/* ==========================================================================
   Shift windows
   ========================================================================== */

function parseHM(value: string | null): { h: number; m: number } | null {
  const match = value ? /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(value.trim()) : null;
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return h > 23 || m > 59 ? null : { h, m };
}

export const hasSchedule = (s: VpSchedule) => parseHM(s.shiftStart) !== null && parseHM(s.shiftEnd) !== null;

// "Flexible · 45 hrs/wk" or "10PM-6AM, Mon-Fri" for a client's schedule line
export function scheduleLabel(s: VpSchedule, weeklyHours?: number | null): string {
  if (s.flexible) return weeklyHours ? `Flexible · ${weeklyHours} hrs/wk` : "Flexible";
  const a = parseHM(s.shiftStart);
  const b = parseHM(s.shiftEnd);
  if (!a || !b) return "No shift set";
  const t = (x: { h: number; m: number }) => `${x.h % 12 === 0 ? 12 : x.h % 12}${x.m ? ":" + String(x.m).padStart(2, "0") : ""}${x.h < 12 ? "AM" : "PM"}`;
  return `${t(a)}-${t(b)}`;
}

export function scheduledMinutes(s: VpSchedule): number {
  const a = parseHM(s.shiftStart);
  const b = parseHM(s.shiftEnd);
  if (!a || !b) return DEFAULT_SHIFT_MINUTES;
  const diff = b.h * 60 + b.m - (a.h * 60 + a.m);
  return diff > 0 ? diff : diff + 1440; // an earlier end means the shift crosses midnight
}

// The shift that STARTS on this local date (null on days off or when there is no schedule)
export function windowForDate(s: VpSchedule, dateKey: string): ShiftWindow | null {
  const a = parseHM(s.shiftStart);
  const b = parseHM(s.shiftEnd);
  const day = parseDateKey(dateKey);
  if (!a || !b || !day) return null;
  const iso = ((dayOfWeekKey(dateKey) + 6) % 7) + 1; // 1 = Mon ... 7 = Sun
  if (!s.workDays.includes(iso)) return null;
  const start = zonedToInstant(day.y, day.m, day.d, a.h, a.m, s.timezone);
  const endKey = b.h * 60 + b.m <= a.h * 60 + a.m ? addDaysKey(dateKey, 1) : dateKey;
  const e = parseDateKey(endKey)!;
  const end = zonedToInstant(e.y, e.m, e.d, b.h, b.m, s.timezone);
  return { dateKey, start, end };
}

export function windowsAround(s: VpSchedule, now: Date, daysBack = 2, daysAhead = 9): ShiftWindow[] {
  if (!hasSchedule(s)) return [];
  const today = localDateKey(now, s.timezone);
  const out: ShiftWindow[] = [];
  for (let i = -daysBack; i <= daysAhead; i++) {
    const w = windowForDate(s, addDaysKey(today, i));
    if (w) out.push(w);
  }
  return out.sort((x, y) => x.start.getTime() - y.start.getTime());
}

/* ==========================================================================
   Sessions
   ========================================================================== */

type Measured = { minutes: number; invalid: boolean };

// An entry longer than the cap (24 hours), or one the system closed at the cap, counts as "no clock-out recorded"
function measure(s: Session, now: Date): Measured {
  if (s.noClockOut) return { minutes: 0, invalid: true };
  const end = s.clockOut ?? now;
  const ms = end.getTime() - s.clockIn.getTime();
  if (ms > STALE_SESSION_HOURS * HOUR) return { minutes: 0, invalid: true };
  return { minutes: Math.max(0, Math.floor(ms / MIN)), invalid: false };
}

// Which shift does a clock-in belong to? The one it falls inside (allowing an early clock-in).
// This is what keeps a 1 AM Saturday clock-in on Friday's shift.
function windowOf(clockIn: Date, windows: ShiftWindow[]): ShiftWindow | null {
  const t = clockIn.getTime();
  let best: ShiftWindow | null = null;
  for (const w of windows) {
    if (t >= w.start.getTime() - EARLY_CLOCK_IN_MINUTES * MIN && t <= w.end.getTime()) {
      if (!best) best = w;
      else {
        const bestStarted = best.start.getTime() <= t;
        const wStarted = w.start.getTime() <= t;
        if (wStarted && (!bestStarted || w.start > best.start)) best = w;
        else if (!wStarted && !bestStarted && w.start < best.start) best = w;
      }
    }
  }
  return best;
}

type Grouped = { byWindow: Map<string, Session[]>; unassigned: Map<string, Session[]> };

function group(sessions: Session[], windows: ShiftWindow[], tz: string): Grouped {
  const byWindow = new Map<string, Session[]>();
  const unassigned = new Map<string, Session[]>();
  const sorted = [...sessions].sort((a, b) => a.clockIn.getTime() - b.clockIn.getTime());
  for (const s of sorted) {
    const w = windowOf(s.clockIn, windows);
    const map = w ? byWindow : unassigned;
    const key = w ? w.dateKey : workDayKey(s.clockIn, tz);
    map.set(key, [...(map.get(key) ?? []), s]);
  }
  return { byWindow, unassigned };
}

function summarize(list: Session[], now: Date) {
  let minutes = 0;
  let invalid = false;
  let live = false;
  for (const s of list) {
    const m = measure(s, now);
    minutes += m.minutes;
    if (m.invalid) invalid = true;
    else if (!s.clockOut) live = true;
  }
  return { minutes, invalid, live };
}

const lateBy = (first: Date, w: ShiftWindow | null) =>
  w ? Math.max(0, Math.floor((first.getTime() - w.start.getTime()) / MIN)) : 0;

/* ==========================================================================
   Status of a VP right now
   ========================================================================== */

export function computeVpStatus(args: {
  schedule: VpSchedule;
  sessions: Session[];
  now: Date;
  displayTz: string;
  leaveDates?: Set<string>; // approved time off (local dates)
  onBreak?: boolean;
}): VpStatus {
  const { schedule, sessions, now, displayTz, leaveDates, onBreak } = args;
  const scheduled = hasSchedule(schedule);
  const windows = windowsAround(schedule, now);
  const shiftMinutes = scheduledMinutes(schedule);
  const nowMs = now.getTime();

  const labels = (w: ShiftWindow | null) => ({
    shift: w ? hourLabel(w.start, displayTz) : "",
    window: w ? `${hourLabel(w.start, displayTz)}-${hourLabel(w.end, displayTz)}` : "",
  });

  const open = sessions.find((s) => !s.clockOut);

  if (open) {
    const w = windowOf(open.clockIn, windows);
    const g = group(sessions, windows, schedule.timezone);
    const list = w ? (g.byWindow.get(w.dateKey) ?? [open]) : (g.unassigned.get(workDayKey(open.clockIn, schedule.timezone)) ?? [open]);
    const first = list[0].clockIn;
    if (measure(open, now).invalid) {
      return { kind: "stale", ...labels(w), hoursToday: 0, since: clockLabel(open.clockIn, displayTz), shiftMinutes };
    }
    const sum = summarize(list, now);
    const late = lateBy(first, w);
    const isLate = late > LATE_GRACE_MINUTES;
    return {
      kind: isLate ? "late" : "ontime",
      ...labels(w),
      lateMinutes: isLate ? late : undefined,
      hoursToday: sum.minutes / 60,
      since: clockLabel(first, displayTz),
      shiftMinutes,
      onBreak: Boolean(onBreak),
      clientId: open.clientId ?? null,
    };
  }

  if (!scheduled) {
    const todayKey = localDateKey(now, schedule.timezone);
    const todays = sessions.filter((x) => workDayKey(x.clockIn, schedule.timezone) === todayKey);
    return { kind: schedule.flexible ? "flexible" : "unscheduled", shift: "", window: "", hoursToday: summarize(todays, now).minutes / 60, shiftMinutes };
  }

  const started = windows.filter((w) => w.start.getTime() <= nowMs);
  const prev = started.length ? started[started.length - 1] : null;
  const next = windows.find((w) => w.start.getTime() > nowMs) ?? null;

  if (prev && nowMs < prev.end.getTime() + DONE_WINDOW_MINUTES * MIN) {
    const g = group(sessions, windows, schedule.timezone);
    const list = g.byWindow.get(prev.dateKey) ?? [];
    if (list.length === 0) {
      if (leaveDates?.has(prev.dateKey)) return { kind: "leave", ...labels(prev), hoursToday: 0, shiftMinutes };
      const sinceStart = Math.floor((nowMs - prev.start.getTime()) / MIN);
      if (sinceStart >= 1) return { kind: "overdue", ...labels(prev), hoursToday: 0, shiftMinutes };
      return { kind: "soon", ...labels(prev), hoursToday: 0, shiftMinutes };
    }
    const sum = summarize(list, now);
    if (sum.invalid && sum.minutes === 0) {
      return { kind: "stale", ...labels(prev), hoursToday: 0, since: clockLabel(list[0].clockIn, displayTz), shiftMinutes };
    }
    const late = lateBy(list[0].clockIn, prev);
    return {
      kind: "done",
      ...labels(prev),
      lateMinutes: late > LATE_GRACE_MINUTES ? late : undefined,
      hoursToday: sum.minutes / 60,
      since: clockLabel(list[0].clockIn, displayTz),
      shiftMinutes,
    };
  }

  return { kind: "soon", ...labels(next ?? prev), hoursToday: 0, shiftMinutes };
}

/* ==========================================================================
   Weekly time log (7 days, Sunday to Saturday, in the VP's own time zone)
   ========================================================================== */

export function buildWeekLog(args: {
  schedule: VpSchedule;
  sessions: Session[];
  now: Date;
  weekStart: string; // a Sunday, "YYYY-MM-DD"
  lowerBound: string; // no "absent" marks before this date
  leaveDates?: Set<string>; // approved time off (local dates)
  leavePay?: Map<string, "PTO" | "UTO">; // PTO / UTO per leave date
  halfDates?: Set<string>; // approved half days
}): DayLog[] {
  const { schedule, sessions, now, weekStart, lowerBound, leaveDates, leavePay, halfDates } = args;
  const tz = schedule.timezone;
  const today = localDateKey(now, tz);
  const windows: ShiftWindow[] = [];
  for (let i = -2; i <= 8; i++) {
    const w = windowForDate(schedule, addDaysKey(weekStart, i));
    if (w) windows.push(w);
  }
  const g = group(sessions, windows, tz);
  const out: DayLog[] = [];

  for (let i = 0; i < 7; i++) {
    const key = addDaysKey(weekStart, i);
    const w = windows.find((x) => x.dateKey === key) ?? null;
    const list = [...(g.byWindow.get(key) ?? []), ...(g.unassigned.get(key) ?? [])].sort(
      (a, b) => a.clockIn.getTime() - b.clockIn.getTime()
    );

    let minutes: number | null = null;
    let late = 0;
    let live = false;
    let noClockOut = false;

    if (list.length > 0) {
      const sum = summarize(list, now);
      minutes = sum.minutes;
      live = sum.live;
      noClockOut = sum.invalid;
      // a 12-4 AM clock-in carried over from the next calendar day (see workDayKey) is not "late" for this day's shift
      const inShift = new Set(g.byWindow.get(key) ?? []);
      const first = list.find((s) => inShift.has(s) || localDateKey(s.clockIn, tz) === key);
      const l = first ? lateBy(first.clockIn, w) : 0;
      late = l > LATE_GRACE_MINUTES ? l : 0;
    } else if (w && key >= lowerBound && now.getTime() >= w.end.getTime() && !leaveDates?.has(key)) {
      minutes = 0; // a scheduled shift that is over, with nothing logged: absent
    }

    out.push({
      key, dow: dayOfWeekKey(key), day: Number(key.slice(8)), minutes, lateMinutes: late, live, noClockOut,
      leave: Boolean(leaveDates?.has(key)), leavePay: leavePay?.get(key) ?? (leaveDates?.has(key) ? "PTO" : null), leaveHalf: Boolean(halfDates?.has(key)), isToday: key === today,
    });
  }
  return out;
}

export const weekTotalMinutes = (log: DayLog[]) => log.reduce((sum, d) => sum + (d.minutes ?? 0), 0);

// The clock-in records that belong to one day (same grouping as the weekly time log), for the calendar's side panel
export function sessionsForDay(schedule: VpSchedule, sessions: Session[], dateKey: string): Session[] {
  const windows: ShiftWindow[] = [];
  for (let i = -2; i <= 2; i++) {
    const w = windowForDate(schedule, addDaysKey(dateKey, i));
    if (w) windows.push(w);
  }
  const g = group(sessions, windows, schedule.timezone);
  return [...(g.byWindow.get(dateKey) ?? []), ...(g.unassigned.get(dateKey) ?? [])].sort(
    (a, b) => a.clockIn.getTime() - b.clockIn.getTime()
  );
}

// Minutes worked in one session; an entry over the cap counts as "no clock-out recorded" (invalid)
export function sessionMinutes(s: Session, now: Date): { minutes: number; invalid: boolean; open: boolean } {
  const m = measure(s, now);
  return { minutes: m.minutes, invalid: m.invalid, open: !s.clockOut && !m.invalid };
}

// For reports: which shift day each record belongs to, and how late the first clock-in of that shift was
export function describeSessions(schedule: VpSchedule, sessions: Session[]): Map<Session, { shiftDate: string; lateMinutes: number }> {
  const out = new Map<Session, { shiftDate: string; lateMinutes: number }>();
  if (sessions.length === 0) return out;
  const tz = schedule.timezone;
  const days = sessions.map((s) => localDateKey(s.clockIn, tz)).sort();
  const windows: ShiftWindow[] = [];
  for (let key = addDaysKey(days[0], -2), i = 0; key <= addDaysKey(days[days.length - 1], 2) && i < 800; key = addDaysKey(key, 1), i++) {
    const w = windowForDate(schedule, key);
    if (w) windows.push(w);
  }
  const byDate = new Map(windows.map((w) => [w.dateKey, w]));
  const g = group(sessions, windows, tz);
  for (const [dateKey, list] of g.byWindow) {
    const w = byDate.get(dateKey) ?? null;
    list.forEach((s, i) => {
      const late = i === 0 ? lateBy(s.clockIn, w) : 0;
      out.set(s, { shiftDate: dateKey, lateMinutes: late > LATE_GRACE_MINUTES ? late : 0 });
    });
  }
  for (const [dateKey, list] of g.unassigned) for (const s of list) out.set(s, { shiftDate: dateKey, lateMinutes: 0 });
  return out;
}


/* ==========================================================================
   A VP with several clients: every client has its own schedule.
   A clock-in belongs to the client it was made for (an old record with no client, or one for a client that is no
   longer linked, goes to the first client). With one client these behave exactly like the single-schedule functions.
   ========================================================================== */

export type ClientSchedule = { clientId: string; schedule: VpSchedule; weeklyHours?: number | null; lowerBound?: string };

export function sessionsOfClient(all: Session[], cs: ClientSchedule, list: ClientSchedule[]): Session[] {
  const known = new Set(list.map((x) => x.clientId));
  const isFirst = list[0]?.clientId === cs.clientId;
  return all.filter((s) => (s.clientId && known.has(s.clientId) ? s.clientId === cs.clientId : isFirst));
}

const MULTI_RANK: Record<VpKind, number> = { overdue: 0, stale: 1, late: 2, ontime: 3, soon: 4, leave: 5, done: 6, flexible: 7, unscheduled: 8 };

export function computeMultiStatus(args: {
  schedules: ClientSchedule[];
  fallback: VpSchedule; // used when the VP has no client
  sessions: Session[];
  now: Date;
  displayTz: string;
  leaveDates?: Set<string>;
  onBreak?: boolean;
}): VpStatus {
  const { schedules, fallback, sessions, now, displayTz, leaveDates, onBreak } = args;
  if (schedules.length === 0) return computeVpStatus({ schedule: fallback, sessions, now, displayTz, leaveDates, onBreak });
  if (schedules.length === 1) {
    const st = computeVpStatus({ schedule: schedules[0].schedule, sessions, now, displayTz, leaveDates, onBreak });
    return { ...st, scheduleClientId: schedules[0].clientId };
  }
  const each = schedules.map((cs) => ({
    cs,
    st: computeVpStatus({ schedule: cs.schedule, sessions: sessionsOfClient(sessions, cs, schedules), now, displayTz, leaveDates, onBreak }),
  }));
  const open = sessions.find((s) => !s.clockOut);
  const openOwner = open ? (each.find((e) => e.cs.clientId === open.clientId) ?? each[0]) : null;
  const chosen = openOwner ?? [...each].sort((a, b) => MULTI_RANK[a.st.kind] - MULTI_RANK[b.st.kind])[0];
  return {
    ...chosen.st,
    hoursToday: each.reduce((n, e) => n + e.st.hoursToday, 0),
    scheduleClientId: chosen.cs.clientId,
    perClient: each.map((e) => ({ clientId: e.cs.clientId, kind: e.st.kind, window: e.st.window })),
  };
}

// The weekly time log of a VP with several clients: hours add up across clients; late/absent come from each client's own shift
export function buildWeekLogMulti(args: {
  schedules: ClientSchedule[];
  fallback: VpSchedule;
  sessions: Session[];
  now: Date;
  weekStart: string;
  lowerBound: string;
  leaveDates?: Set<string>;
  leavePay?: Map<string, "PTO" | "UTO">;
  halfDates?: Set<string>;
}): DayLog[] {
  const { schedules, fallback, sessions, lowerBound, ...rest } = args;
  if (schedules.length === 0) return buildWeekLog({ schedule: fallback, sessions, lowerBound, ...rest });
  const logs = schedules.map((cs) =>
    buildWeekLog({ schedule: cs.schedule, sessions: schedules.length === 1 ? sessions : sessionsOfClient(sessions, cs, schedules), lowerBound: cs.lowerBound ?? lowerBound, ...rest })
  );
  if (logs.length === 1) return logs[0];
  return logs[0].map((d, i) => {
    const days = logs.map((l) => l[i]);
    const any = days.some((x) => x.minutes !== null);
    return {
      ...d,
      minutes: any ? days.reduce((n, x) => n + (x.minutes ?? 0), 0) : null,
      lateMinutes: Math.max(...days.map((x) => x.lateMinutes)),
      live: days.some((x) => x.live),
      noClockOut: days.some((x) => x.noClockOut),
    };
  });
}

export function sessionsForDayMulti(schedules: ClientSchedule[], fallback: VpSchedule, sessions: Session[], dateKey: string): Session[] {
  if (schedules.length === 0) return sessionsForDay(fallback, sessions, dateKey);
  if (schedules.length === 1) return sessionsForDay(schedules[0].schedule, sessions, dateKey);
  const out = new Set<Session>();
  for (const cs of schedules) for (const s of sessionsForDay(cs.schedule, sessionsOfClient(sessions, cs, schedules), dateKey)) out.add(s);
  return [...out].sort((a, b) => a.clockIn.getTime() - b.clockIn.getTime());
}

export function describeSessionsMulti(schedules: ClientSchedule[], fallback: VpSchedule, sessions: Session[]): Map<Session, { shiftDate: string; lateMinutes: number }> {
  if (schedules.length === 0) return describeSessions(fallback, sessions);
  if (schedules.length === 1) return describeSessions(schedules[0].schedule, sessions);
  const out = new Map<Session, { shiftDate: string; lateMinutes: number }>();
  for (const cs of schedules) for (const [k, v] of describeSessions(cs.schedule, sessionsOfClient(sessions, cs, schedules))) out.set(k, v);
  return out;
}
