// Everything the admin screens read from the database. Runs on the server as the logged-in admin,
// so row-level security still decides what can be seen. Pure rules live in lib/schedule.ts.

import { createClient } from "@/lib/supabase/server";
import { ADMIN_TIMEZONE } from "./attendance-rules";
import {
  addDaysKey as addDays,
  expandLeaveDates,
  computeMultiStatus,
  computeVpStatus,
  isValidTimeZone,
  localDateKey,
  parseDateKey,
  weekStartKey,
  zonedToInstant,
  addDaysKey,
  type ClientSchedule,
  type Session,
  type VpSchedule,
  type VpStatus,
} from "./schedule";

// How far back we read clock-in records to work out a VP's current status
const STATUS_LOOKBACK_DAYS = 4;
const PAGE = 1000; // Supabase returns at most 1000 rows per request

export type ClientLink = {
  id: string;
  company_name: string;
  contact_name: string | null;
  started_at: string; // when the link began (YYYY-MM-DD): the earliest day that can be marked absent
  hired_on: string | null; // this client's own date of hire for the VP (null = use the VP's hire date)
  schedule: VpSchedule; // this client's own schedule for the VP (Fixed shift or Flexible)
  weeklyHours: number | null; // target hours per week when the schedule is Flexible
};

export type VpRecord = {
  id: string;
  full_name: string;
  email: string;
  phone: string | null; // +639171234567
  photoPath: string | null;
  status: string; // active | paused | offboarded
  timezone: string;
  schedule: VpSchedule;
  weeklyHours: number | null; // target hours per week (flexible VPs)
  createdAt: string; // ISO
  employmentType: "full_time" | "part_time";
  hiredOn: string; // YYYY-MM-DD: drives the 3-month and 1-year time-off alerts
  timeOffEnabled: boolean;
  archivedAt: string | null;
  clients: ClientLink[];
};

export type VpWithStatus = VpRecord & { live: VpStatus };

export type ClientRecord = {
  id: string;
  company_name: string;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  logoPath: string | null;
  status: string;
  archivedAt?: string | null;
  vps: { id: string; full_name: string; status: string }[];
};

export type LeaveAttachment = { id: string; file_name: string; mime_type: string; size_bytes: number; path?: string };
export type LeaveRequestRow = {
  id: string;
  vp_id: string;
  type_id: string;
  type_name: string;
  start_date: string;
  end_date: string;
  days: number;
  half_day?: boolean;
  status: "pending" | "approved" | "denied" | "cancelled";
  note: string | null;
  decision_note: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  created_at: string;
  pay_kind: "paid" | "unpaid" | null;
  pay_label: "PTO" | "UTO" | null;
  pay_by_client: boolean; // Birthday: the client chooses Paid / Unpaid when approving
  uses_credits: boolean;
  delete_requested_at: string | null;
  delete_request_note: string | null;
  attachments: LeaveAttachment[];
};
export type LeaveOverview = {
  year: number;
  enabled: boolean;
  period_start: string | null;
  total: number;
  used: number;
  pending: number;
  remaining: number;
  requests: LeaveRequestRow[];
};

/* ------------------------------ helpers ------------------------------ */

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>;

export class DataError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

async function fetchAll<T>(build: (from: number, to: number) => Page<T>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new DataError(error.message, error.code);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

// every active client's own schedule for this VP (the input of the multi-client status / time-log functions)
export const clientSchedules = (vp: VpRecord): ClientSchedule[] => vp.clients.map((c) => ({ clientId: c.id, schedule: c.schedule, weeklyHours: c.weeklyHours }));

const asArray = <T>(v: T | T[] | null | undefined): T[] => (Array.isArray(v) ? v : v ? [v] : []);

type Raw = Record<string, unknown>;

function toVpRecord(row: Raw): VpRecord {
  const timezone = isValidTimeZone(String(row.timezone)) ? String(row.timezone) : "UTC";
  const own: VpSchedule = {
    timezone,
    workDays: Array.isArray(row.work_days) ? (row.work_days as number[]).map(Number) : [1, 2, 3, 4, 5],
    shiftStart: row.shift_start ? String(row.shift_start) : null,
    shiftEnd: row.shift_end ? String(row.shift_end) : null,
    flexible: row.schedule_type === "flexible",
  };
  const ownHours = row.weekly_hours != null ? Number(row.weekly_hours) : null;
  const links: ClientLink[] = [];
  for (const a of asArray(row.client_vp_assignments as Raw | Raw[] | null)) {
    for (const c of asArray(a.clients as Raw | Raw[] | null)) {
      if (c.archived_at) continue; // archived clients disappear everywhere
      links.push({
        id: String(c.id),
        company_name: String(c.company_name),
        contact_name: c.contact_name ? String(c.contact_name) : null,
        started_at: String(a.started_at),
        hired_on: a.hired_on ? String(a.hired_on) : null,
        // a link with no schedule of its own follows the VP's schedule
        ...(a.schedule_type
          ? {
              schedule: {
                timezone,
                workDays: Array.isArray(a.work_days) ? (a.work_days as number[]).map(Number) : own.workDays,
                shiftStart: a.shift_start ? String(a.shift_start) : null,
                shiftEnd: a.shift_end ? String(a.shift_end) : null,
                flexible: a.schedule_type === "flexible",
              } as VpSchedule,
              weeklyHours: a.weekly_hours != null ? Number(a.weekly_hours) : null,
            }
          : { schedule: own, weeklyHours: ownHours }),
      });
    }
  }
  return {
    id: String(row.id),
    full_name: String(row.full_name),
    email: String(row.email),
    phone: row.phone ? String(row.phone) : null,
    photoPath: row.photo_path ? String(row.photo_path) : null,
    status: String(row.status ?? "active"),
    timezone,
    schedule: {
      timezone,
      workDays: Array.isArray(row.work_days) ? (row.work_days as number[]).map(Number) : [1, 2, 3, 4, 5],
      shiftStart: row.shift_start ? String(row.shift_start) : null,
      shiftEnd: row.shift_end ? String(row.shift_end) : null,
      flexible: row.schedule_type === "flexible",
    },
    weeklyHours: row.weekly_hours != null ? Number(row.weekly_hours) : null,
    createdAt: String(row.created_at),
    employmentType: row.employment_type === "part_time" ? "part_time" : "full_time",
    hiredOn: row.hired_on ? String(row.hired_on) : String(row.created_at).slice(0, 10),
    timeOffEnabled: row.time_off_enabled !== false,
    archivedAt: row.archived_at ? String(row.archived_at) : null,
    clients: links,
  };
}

const toSession = (r: Raw): Session => ({
  clockIn: new Date(String(r.clock_in_at)),
  clockOut: r.clock_out_at ? new Date(String(r.clock_out_at)) : null,
  clientId: r.client_id ? String(r.client_id) : null,
  noClockOut: r.no_clock_out === true,
});

const VP_COLUMNS =
  "id, full_name, email, phone, photo_path, status, timezone, work_days, shift_start, shift_end, created_at, employment_type, hired_on, time_off_enabled, archived_at, schedule_type, weekly_hours, " +
  "client_vp_assignments(started_at, hired_on, ended_at, schedule_type, work_days, shift_start, shift_end, weekly_hours, clients(id, company_name, contact_name, archived_at))";

/* ------------------------------ VPs ------------------------------ */

// Every active VP with their live status (the VPs tab, and the status chips on the Clients tab)
export async function loadVpDirectory(now: Date): Promise<VpWithStatus[]> {
  const supabase = await createClient();

  // the four reads do not depend on each other: run them together (one round trip of waiting instead of four)
  const since = new Date(now.getTime() - STATUS_LOOKBACK_DAYS * 86_400_000).toISOString();
  const dayKey = localDateKey(now, "UTC");
  const [vpRows, sessionRows, leaveRows, breakRows] = await Promise.all([
  fetchAll<Raw>((from, to) =>
    supabase
      .from("vps")
      .select(VP_COLUMNS)
      .eq("status", "active")
      .is("archived_at", null)
      .is("client_vp_assignments.ended_at", null) // only current client links
      .order("full_name")
      .order("id")
      .range(from, to) as unknown as Page<Raw>
  ),
  fetchAll<Raw>((from, to) =>
    supabase
      .from("attendance_records")
      .select("vp_id, clock_in_at, clock_out_at, client_id, no_clock_out")
      .or(`clock_out_at.is.null,clock_in_at.gte.${since}`) // recent, plus anything still open
      .order("clock_in_at")
      .order("id")
      .range(from, to) as unknown as Page<Raw>
  ),
  fetchAll<Raw>((from, to) =>
    supabase
      .from("leave_requests")
      .select("vp_id, start_date, end_date, status")
      .eq("status", "approved")
      .gte("end_date", addDays(dayKey, -3))
      .lte("start_date", addDays(dayKey, 10))
      .order("start_date")
      .order("id")
      .range(from, to) as unknown as Page<Raw>
  ),
  fetchAll<Raw>((from, to) =>
    supabase
      .from("attendance_breaks")
      .select("id, attendance_records(vp_id)")
      .is("ended_at", null)
      .order("id")
      .range(from, to) as unknown as Page<Raw>
  ),
  ]);

  const byVp = new Map<string, Session[]>();
  for (const r of sessionRows) {
    const key = String(r.vp_id);
    byVp.set(key, [...(byVp.get(key) ?? []), toSession(r)]);
  }

  // Approved time off around today, and who is on a break right now (read above)
  const leaveByVp = new Map<string, { start_date: string; end_date: string; status: string }[]>();
  for (const r of leaveRows) {
    const key = String(r.vp_id);
    leaveByVp.set(key, [...(leaveByVp.get(key) ?? []), { start_date: String(r.start_date), end_date: String(r.end_date), status: "approved" }]);
  }
  const onBreak = new Set<string>();
  for (const b of breakRows) for (const rec of asArray(b.attendance_records as Raw | Raw[] | null)) onBreak.add(String(rec.vp_id));

  return vpRows.map((row) => {
    const vp = toVpRecord(row);
    const live = computeMultiStatus({
      schedules: clientSchedules(vp),
      fallback: vp.schedule,
      sessions: byVp.get(vp.id) ?? [],
      now,
      displayTz: ADMIN_TIMEZONE,
      leaveDates: expandLeaveDates(leaveByVp.get(vp.id) ?? [], vp.schedule.workDays),
      onBreak: onBreak.has(vp.id),
    });
    return { ...vp, live };
  });
}

export type VpProfile = {
  vp: VpRecord;
  sessions: Session[]; // everything from a few days before the oldest week shown, up to now
  live: VpStatus;
  lowerBound: string; // no "absent" marks before this date (YYYY-MM-DD, VP time zone)
  today: string; // today's date in the VP's time zone
  viewStart: string; // the Sunday of the week being viewed
  thisWeekStart: string; // the Sunday of the current week
  leave: LeaveOverview;
  leaveDates: Set<string>;
  link: { encrypted: string | null; createdAt: string; lastUsedAt: string | null } | null;
};

// One VP with the clock-in records needed for the status and for the week(s) being shown.
// requestedWeek = any date (YYYY-MM-DD) inside the week to view; invalid or empty = this week.
export async function loadVpProfile(id: string, now: Date, requestedWeek: string | null): Promise<VpProfile | null> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("vps")
    .select(VP_COLUMNS)
    .eq("id", id)
    .is("archived_at", null) // archived VPs only show on the Archives page
    .is("client_vp_assignments.ended_at", null)
    .maybeSingle();
  if (error) throw new DataError(error.message, error.code);
  if (!data) return null;
  const vp = toVpRecord(data as unknown as Raw);

  // Weeks belong to the VP's own time zone (their schedule is in it)
  const today = localDateKey(now, vp.timezone);
  const requested = requestedWeek && parseDateKey(requestedWeek) ? requestedWeek : today;
  const viewStart = weekStartKey(requested);
  const thisWeekStart = weekStartKey(today);
  const oldest = parseDateKey(addDaysKey(viewStart < thisWeekStart ? viewStart : thisWeekStart, -3))!;
  const fromIso = zonedToInstant(oldest.y, oldest.m, oldest.d, 0, 0, vp.timezone).toISOString();

  const rows = await fetchAll<Raw>((from, to) =>
    supabase
      .from("attendance_records")
      .select("vp_id, clock_in_at, clock_out_at, client_id, no_clock_out")
      .eq("vp_id", id)
      .or(`clock_out_at.is.null,clock_in_at.gte.${fromIso}`)
      .order("clock_in_at")
      .order("id")
      .range(from, to) as unknown as Page<Raw>
  );
  const sessions = rows.map(toSession);

  // Lower bound for "absent" marks: the VP's record or their first client link, whichever is earlier
  const createdKey = localDateKey(new Date(vp.createdAt), vp.timezone);
  const firstLink = vp.clients.map((c) => c.started_at).sort()[0];
  const lowerBound = firstLink && firstLink < createdKey ? firstLink : createdKey;

  const { data: leaveData, error: leaveError } = await supabase.rpc("admin_leave_overview", { p_vp_id: id });
  if (leaveError) throw new DataError(leaveError.message, leaveError.code);
  const leave = leaveData as LeaveOverview;
  const leaveDates = expandLeaveDates(leave.requests, vp.schedule.workDays);

  const { data: br } = await supabase.from("attendance_breaks").select("id, attendance_records!inner(vp_id)").is("ended_at", null).eq("attendance_records.vp_id", id).limit(1);
  const live = computeMultiStatus({ schedules: clientSchedules(vp), fallback: vp.schedule, sessions, now, displayTz: ADMIN_TIMEZONE, leaveDates, onBreak: (br ?? []).length > 0 });

  const { data: tok } = await supabase.from("access_tokens").select("token_enc, created_at, last_used_at").eq("vp_id", id).is("revoked_at", null).maybeSingle();
  const link = tok ? { encrypted: tok.token_enc ? String(tok.token_enc) : null, createdAt: String(tok.created_at), lastUsedAt: tok.last_used_at ? String(tok.last_used_at) : null } : null;

  return { vp, sessions, live, lowerBound, today, viewStart, thisWeekStart, leave, leaveDates, link };
}

/* ------------------------------ Time-off types ------------------------------ */

export type LeaveTypeOption = { id: string; name: string; pay_kind: "paid" | "unpaid" | "client_choice"; counts_against_balance: boolean };

// The active types of time off (for the "Add time off" form of an admin)
export async function loadLeaveTypes(): Promise<LeaveTypeOption[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("leave_types").select("id, name, pay_kind, counts_against_balance").eq("is_active", true).order("sort_order");
  if (error) throw new DataError(error.message, error.code);
  return (data ?? []) as LeaveTypeOption[];
}

/* ------------------------------ Clients ------------------------------ */

export async function loadClients(): Promise<ClientRecord[]> {
  const supabase = await createClient();
  const rows = await fetchAll<Raw>((from, to) =>
    supabase
      .from("clients")
      .select(
        "id, company_name, contact_name, contact_email, contact_phone, logo_path, status, " +
          "client_vp_assignments(ended_at, vps(id, full_name, status, archived_at))"
      )
      .is("archived_at", null)
      .is("client_vp_assignments.ended_at", null)
      .order("company_name")
      .order("id")
      .range(from, to) as unknown as Page<Raw>
  );

  return rows.map((r) => {
    const vps: ClientRecord["vps"] = [];
    for (const a of asArray(r.client_vp_assignments as Raw | Raw[] | null)) {
      for (const v of asArray(a.vps as Raw | Raw[] | null)) {
        if (!v.archived_at) vps.push({ id: String(v.id), full_name: String(v.full_name), status: String(v.status) });
      }
    }
    return {
      id: String(r.id),
      company_name: String(r.company_name),
      contact_name: r.contact_name ? String(r.contact_name) : null,
      contact_email: r.contact_email ? String(r.contact_email) : null,
      contact_phone: r.contact_phone ? String(r.contact_phone) : null,
      logoPath: r.logo_path ? String(r.logo_path) : null,
      status: String(r.status),
      vps,
    };
  });
}

// Active VPs for a picker (id and name only: cheap to load)
export async function loadVpOptions(): Promise<{ id: string; full_name: string }[]> {
  const supabase = await createClient();
  const rows = await fetchAll<Raw>((from, to) =>
    supabase.from("vps").select("id, full_name").eq("status", "active").is("archived_at", null).order("full_name").order("id").range(from, to) as unknown as Page<Raw>
  );
  return rows.map((r) => ({ id: String(r.id), full_name: String(r.full_name) }));
}

/* ------------------------------ One client (the page opened from the Clients tab) ------------------------------ */

export type ClientProfileVp = {
  vp: VpRecord;
  hiredOn: string; // when this VP started with THIS client (YYYY-MM-DD)
  schedule: VpSchedule; // this client's own schedule for the VP
  sessions: Session[]; // only hours worked for this client (or saved without a client)
  live: VpStatus;
  leave: LeaveOverview;
  leaveDates: Set<string>;
};

export type ClientProfile = {
  client: { id: string; company_name: string; contact_name: string | null; contact_email: string | null; contact_phone: string | null; logoPath: string | null; status: string };
  vps: ClientProfileVp[];
  link: { encrypted: string | null; createdAt: string; lastUsedAt: string | null } | null;
  today: string; // today's date in the admin time zone
  viewStart: string; // the Sunday of the week being viewed
  thisWeekStart: string;
};

// requestedWeek = any date (YYYY-MM-DD) inside the week to view; invalid or empty = this week.
export async function loadClientProfile(id: string, now: Date, requestedWeek: string | null): Promise<ClientProfile | null> {
  const supabase = await createClient();

  const { data: c, error } = await supabase
    .from("clients")
    .select("id, company_name, contact_name, contact_email, contact_phone, logo_path, status")
    .eq("id", id)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw new DataError(error.message, error.code);
  if (!c) return null;

  // the VPs who work for this client right now
  const { data: links, error: linkError } = await supabase.from("client_vp_assignments").select("vp_id").eq("client_id", id).is("ended_at", null);
  if (linkError) throw new DataError(linkError.message, linkError.code);
  const vpIds = (links ?? []).map((l) => String(l.vp_id));

  const today = localDateKey(now, ADMIN_TIMEZONE);
  const requested = requestedWeek && parseDateKey(requestedWeek) ? requestedWeek : today;
  const viewStart = weekStartKey(requested);
  const thisWeekStart = weekStartKey(today);

  let vps: ClientProfileVp[] = [];
  if (vpIds.length > 0) {
    const vpRows = await fetchAll<Raw>((from, to) =>
      supabase
        .from("vps")
        .select(VP_COLUMNS)
        .in("id", vpIds)
        .eq("status", "active")
        .is("archived_at", null)
        .is("client_vp_assignments.ended_at", null)
        .order("full_name")
        .order("id")
        .range(from, to) as unknown as Page<Raw>
    );

    // a few days before the oldest week shown (VPs can be in other time zones), up to now
    const oldest = parseDateKey(addDaysKey(viewStart < thisWeekStart ? viewStart : thisWeekStart, -4))!;
    const fromIso = zonedToInstant(oldest.y, oldest.m, oldest.d, 0, 0, "UTC").toISOString();
    const sessionRows = await fetchAll<Raw>((from, to) =>
      supabase
        .from("attendance_records")
        .select("vp_id, clock_in_at, clock_out_at, client_id, no_clock_out")
        .in("vp_id", vpIds)
        .or(`client_id.eq.${id},client_id.is.null`) // hours for THIS client (or saved without one)
        .or(`clock_out_at.is.null,clock_in_at.gte.${fromIso}`)
        .order("clock_in_at")
        .order("id")
        .range(from, to) as unknown as Page<Raw>
    );
    const sessionsByVp = new Map<string, Session[]>();
    for (const r of sessionRows) sessionsByVp.set(String(r.vp_id), [...(sessionsByVp.get(String(r.vp_id)) ?? []), toSession(r)]);

    const breakRows = await fetchAll<Raw>((from, to) =>
      supabase
        .from("attendance_breaks")
        .select("id, attendance_records!inner(vp_id)")
        .is("ended_at", null)
        .in("attendance_records.vp_id", vpIds)
        .order("id")
        .range(from, to) as unknown as Page<Raw>
    );
    const onBreak = new Set<string>();
    for (const b of breakRows) for (const rec of asArray(b.attendance_records as Raw | Raw[] | null)) onBreak.add(String(rec.vp_id));

    vps = await Promise.all(
      vpRows.map(async (row) => {
        const vp = toVpRecord(row);
        const { data: leaveData, error: leaveError } = await supabase.rpc("admin_leave_overview", { p_vp_id: vp.id });
        if (leaveError) throw new DataError(leaveError.message, leaveError.code);
        const leave = leaveData as LeaveOverview;
        const leaveDates = expandLeaveDates(leave.requests, vp.schedule.workDays);
        const sessions = sessionsByVp.get(vp.id) ?? [];
        const mine = vp.clients.find((l) => l.id === id);
        const schedule = mine?.schedule ?? vp.schedule;
        const live = computeMultiStatus({ schedules: mine ? [{ clientId: id, schedule }] : [], fallback: vp.schedule, sessions, now, displayTz: ADMIN_TIMEZONE, leaveDates, onBreak: onBreak.has(vp.id) });
        const hiredOn = mine?.started_at ?? localDateKey(new Date(vp.createdAt), vp.timezone);
        return { vp, schedule, hiredOn, sessions, live, leave, leaveDates };
      })
    );
  }

  const { data: tok } = await supabase.from("access_tokens").select("token_enc, created_at, last_used_at").eq("client_id", id).is("revoked_at", null).maybeSingle();
  const link = tok ? { encrypted: tok.token_enc ? String(tok.token_enc) : null, createdAt: String(tok.created_at), lastUsedAt: tok.last_used_at ? String(tok.last_used_at) : null } : null;

  return {
    client: {
      id: String(c.id),
      company_name: String(c.company_name),
      contact_name: c.contact_name ? String(c.contact_name) : null,
      contact_email: c.contact_email ? String(c.contact_email) : null,
      contact_phone: c.contact_phone ? String(c.contact_phone) : null,
      logoPath: c.logo_path ? String(c.logo_path) : null,
      status: String(c.status),
    },
    vps,
    link,
    today,
    viewStart,
    thisWeekStart,
  };
}

/* ------------------------------ Time off board + Admins ------------------------------ */

export type LeaveBoardRow = {
  id: string;
  vp_id: string;
  vp_name: string;
  vp_photo: string | null;
  type_name: string;
  start_date: string;
  end_date: string;
  days: number;
  status: string;
  note: string | null;
  decision_note: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  created_at: string;
  pay_kind: "paid" | "unpaid" | null;
  pay_by_client: boolean;
  delete_requested_at: string | null;
  delete_request_note: string | null;
  attachments: LeaveAttachment[];
};

// status = "pending" | "approved" | "denied" | "cancelled" | "delete_requested" | "all"
export async function loadLeaveBoard(status: string): Promise<LeaveBoardRow[]> {
  const supabase = await createClient();
  let query = supabase
    .from("leave_requests")
    .select(
      "id, vp_id, start_date, end_date, days, status, note, decision_note, decided_by_name, decided_at, created_at, " +
        "pay_kind, delete_requested_at, delete_request_note, " +
        "vps!inner(full_name, photo_path, archived_at), leave_types(name, pay_kind), leave_attachments(id, file_name, mime_type, size_bytes, storage_path)"
    )
    .is("deleted_at", null)
    .is("vps.archived_at", null)
    .order("created_at", { ascending: false })
    .limit(300);
  if (["pending", "approved", "denied", "cancelled"].includes(status)) query = query.eq("status", status);
  if (status === "delete_requested") query = query.not("delete_requested_at", "is", null);
  const { data, error } = await query;
  if (error) throw new DataError(error.message, error.code);
  return ((data ?? []) as unknown as Raw[]).map((r) => {
    const vp = asArray(r.vps as Raw | Raw[] | null)[0] ?? {};
    const type = asArray(r.leave_types as Raw | Raw[] | null)[0] ?? {};
    return {
      id: String(r.id),
      vp_id: String(r.vp_id),
      vp_name: String(vp.full_name ?? "Unknown VP"),
      vp_photo: vp.photo_path ? String(vp.photo_path) : null,
      type_name: String(type.name ?? "Time off"),
      start_date: String(r.start_date),
      end_date: String(r.end_date),
      days: Number(r.days),
      status: String(r.status),
      note: r.note ? String(r.note) : null,
      decision_note: r.decision_note ? String(r.decision_note) : null,
      decided_by_name: r.decided_by_name ? String(r.decided_by_name) : null,
      decided_at: r.decided_at ? String(r.decided_at) : null,
      created_at: String(r.created_at),
      pay_kind: r.pay_kind === "paid" || r.pay_kind === "unpaid" ? r.pay_kind : null,
      pay_by_client: type.pay_kind === "client_choice",
      delete_requested_at: r.delete_requested_at ? String(r.delete_requested_at) : null,
      delete_request_note: r.delete_request_note ? String(r.delete_request_note) : null,
      attachments: asArray(r.leave_attachments as Raw | Raw[] | null).map((a) => ({
        id: String(a.id),
        file_name: String(a.file_name),
        mime_type: String(a.mime_type),
        size_bytes: Number(a.size_bytes),
        path: String(a.storage_path),
      })),
    };
  });
}

export type AdminRecord = { id: string; full_name: string; email: string; role: "admin" | "super_admin" };

export async function loadAdmins(): Promise<AdminRecord[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("admin_profiles").select("id, full_name, email, role").order("created_at");
  if (error) throw new DataError(error.message, error.code);
  return (data ?? []).map((a) => ({ id: String(a.id), full_name: String(a.full_name), email: String(a.email), role: a.role === "super_admin" ? "super_admin" : "admin" }));
}


/* ------------------------------ Alerts (the bell), credit history, archives ------------------------------ */

export type AdminAlert = {
  kind: "delete_request" | "reset_due" | "credits_due";
  key: string;
  dismissed: boolean; // the calling admin pressed X on it
  vp_id: string;
  vp_name: string;
  request_id?: string;
  title: string;
  body: string;
  when: string;
};

// What needs the admin's attention: delete requests, 1-year resets, 3-month credits. Computed live, so it is never stale.
export async function loadAlerts(): Promise<AdminAlert[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_alerts");
  if (error) throw new DataError(error.message, error.code);
  return (data ?? []) as AdminAlert[];
}

export type CreditPeriod = {
  id: string;
  period_start: string;
  period_end: string | null;
  open: boolean;
  closed_at: string | null;
  closed_by_name: string | null;
  reset_note: string | null;
  total: number;
  used: number;
  pending: number;
  entries: { id: string; days: number; reason: string | null; by: string | null; at: string }[];
  requests: {
    id: string; type_name: string; start_date: string; end_date: string; days: number; status: string;
    pay_kind: string | null; uses_credits: boolean; deleted_at: string | null; deleted_by_name: string | null;
  }[];
};

// Every credit period of one VP, newest first. Nothing is ever removed by a reset.
export async function loadCreditHistory(vpId: string): Promise<CreditPeriod[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_credit_history", { p_vp_id: vpId });
  if (error) throw new DataError(error.message, error.code);
  return (data ?? []) as CreditPeriod[];
}

export type ArchivedItem = { kind: "vp" | "client"; id: string; name: string; sub: string | null; archivedAt: string };

export async function loadArchives(): Promise<ArchivedItem[]> {
  const supabase = await createClient();
  const [vps, clients] = await Promise.all([
    fetchAll<Raw>((from, to) => supabase.from("vps").select("id, full_name, email, archived_at").not("archived_at", "is", null).order("archived_at", { ascending: false }).order("id").range(from, to) as unknown as Page<Raw>),
    fetchAll<Raw>((from, to) => supabase.from("clients").select("id, company_name, contact_name, archived_at").not("archived_at", "is", null).order("archived_at", { ascending: false }).order("id").range(from, to) as unknown as Page<Raw>),
  ]);
  return [
    ...vps.map((v): ArchivedItem => ({ kind: "vp", id: String(v.id), name: String(v.full_name), sub: v.email ? String(v.email) : null, archivedAt: String(v.archived_at) })),
    ...clients.map((c): ArchivedItem => ({ kind: "client", id: String(c.id), name: String(c.company_name), sub: c.contact_name ? String(c.contact_name) : null, archivedAt: String(c.archived_at) })),
  ].sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
}


/* ------------------------------ Time entries (admin can correct them) ------------------------------ */

export type TimeEntry = {
  id: string;
  clockIn: string; // ISO instants
  clockOut: string | null;
  clientId: string | null;
  noClockOut: boolean;
  addedByAdmin: boolean;
  editedAt: string | null;
  editedByName: string | null;
  originalClockIn: string | null; // what the VP's own clock recorded, kept the first time an admin changed it
  originalClockOut: string | null;
  breaks: { startedAt: string; endedAt: string | null }[];
};

// Every clock-in record of one VP between two local dates (inclusive, in the VP's time zone), with their breaks
export async function loadVpEntries(vpId: string, tz: string, fromKey: string, toKey: string): Promise<TimeEntry[]> {
  const a = parseDateKey(fromKey);
  const b = parseDateKey(addDaysKey(toKey, 1));
  if (!a || !b) return [];
  const supabase = await createClient();
  const fromIso = zonedToInstant(a.y, a.m, a.d, 0, 0, tz).toISOString();
  const toIso = zonedToInstant(b.y, b.m, b.d, 0, 0, tz).toISOString();
  const rows = await fetchAll<Raw>((from, to) =>
    supabase
      .from("attendance_records")
      .select("id, clock_in_at, clock_out_at, client_id, no_clock_out, added_by_admin, edited_at, edited_by_name, original_clock_in_at, original_clock_out_at, attendance_breaks(started_at, ended_at)")
      .eq("vp_id", vpId)
      .gte("clock_in_at", fromIso)
      .lt("clock_in_at", toIso)
      .order("clock_in_at")
      .order("id")
      .range(from, to) as unknown as Page<Raw>
  );
  return rows.map((r) => ({
    id: String(r.id),
    clockIn: String(r.clock_in_at),
    clockOut: r.clock_out_at ? String(r.clock_out_at) : null,
    clientId: r.client_id ? String(r.client_id) : null,
    noClockOut: r.no_clock_out === true,
    addedByAdmin: r.added_by_admin === true,
    editedAt: r.edited_at ? String(r.edited_at) : null,
    editedByName: r.edited_by_name ? String(r.edited_by_name) : null,
    originalClockIn: r.original_clock_in_at ? String(r.original_clock_in_at) : null,
    originalClockOut: r.original_clock_out_at ? String(r.original_clock_out_at) : null,
    breaks: asArray(r.attendance_breaks as Raw | Raw[] | null).map((b2) => ({ startedAt: String(b2.started_at), endedAt: b2.ended_at ? String(b2.ended_at) : null })),
  }));
}
