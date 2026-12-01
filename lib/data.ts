// Everything the admin screens read from the database. Runs on the server as the logged-in admin,
// so row-level security still decides what can be seen. Pure rules live in lib/schedule.ts.

import { createClient } from "@/lib/supabase/server";
import { ADMIN_TIMEZONE } from "./attendance-rules";
import {
  addDaysKey as addDays,
  expandLeaveDates,
  computeVpStatus,
  isValidTimeZone,
  localDateKey,
  parseDateKey,
  weekStartKey,
  zonedToInstant,
  addDaysKey,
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
  started_at: string; // "Hired on", YYYY-MM-DD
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
  createdAt: string; // ISO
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
  status: "pending" | "approved" | "denied" | "cancelled";
  note: string | null;
  decision_note: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  created_at: string;
  attachments: LeaveAttachment[];
};
export type LeaveOverview = {
  year: number;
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

const asArray = <T>(v: T | T[] | null | undefined): T[] => (Array.isArray(v) ? v : v ? [v] : []);

type Raw = Record<string, unknown>;

function toVpRecord(row: Raw): VpRecord {
  const timezone = isValidTimeZone(String(row.timezone)) ? String(row.timezone) : "UTC";
  const links: ClientLink[] = [];
  for (const a of asArray(row.client_vp_assignments as Raw | Raw[] | null)) {
    for (const c of asArray(a.clients as Raw | Raw[] | null)) {
      links.push({
        id: String(c.id),
        company_name: String(c.company_name),
        contact_name: c.contact_name ? String(c.contact_name) : null,
        started_at: String(a.started_at),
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
    },
    createdAt: String(row.created_at),
    clients: links,
  };
}

const toSession = (r: Raw): Session => ({
  clockIn: new Date(String(r.clock_in_at)),
  clockOut: r.clock_out_at ? new Date(String(r.clock_out_at)) : null,
  clientId: r.client_id ? String(r.client_id) : null,
});

const VP_COLUMNS =
  "id, full_name, email, phone, photo_path, status, timezone, work_days, shift_start, shift_end, created_at, " +
  "client_vp_assignments(started_at, ended_at, clients(id, company_name, contact_name))";

/* ------------------------------ VPs ------------------------------ */

// Every active VP with their live status (the VPs tab, and the status chips on the Clients tab)
export async function loadVpDirectory(now: Date): Promise<VpWithStatus[]> {
  const supabase = await createClient();

  const vpRows = await fetchAll<Raw>((from, to) =>
    supabase
      .from("vps")
      .select(VP_COLUMNS)
      .eq("status", "active")
      .is("client_vp_assignments.ended_at", null) // only current client links
      .order("full_name")
      .order("id")
      .range(from, to) as unknown as Page<Raw>
  );

  const since = new Date(now.getTime() - STATUS_LOOKBACK_DAYS * 86_400_000).toISOString();
  const sessionRows = await fetchAll<Raw>((from, to) =>
    supabase
      .from("attendance_records")
      .select("vp_id, clock_in_at, clock_out_at, client_id")
      .or(`clock_out_at.is.null,clock_in_at.gte.${since}`) // recent, plus anything still open
      .order("clock_in_at")
      .order("id")
      .range(from, to) as unknown as Page<Raw>
  );

  const byVp = new Map<string, Session[]>();
  for (const r of sessionRows) {
    const key = String(r.vp_id);
    byVp.set(key, [...(byVp.get(key) ?? []), toSession(r)]);
  }

  // Approved time off around today, and who is on a break right now
  const dayKey = localDateKey(now, "UTC");
  const leaveRows = await fetchAll<Raw>((from, to) =>
    supabase
      .from("leave_requests")
      .select("vp_id, start_date, end_date, status")
      .eq("status", "approved")
      .gte("end_date", addDays(dayKey, -3))
      .lte("start_date", addDays(dayKey, 10))
      .order("start_date")
      .order("id")
      .range(from, to) as unknown as Page<Raw>
  );
  const leaveByVp = new Map<string, { start_date: string; end_date: string; status: string }[]>();
  for (const r of leaveRows) {
    const key = String(r.vp_id);
    leaveByVp.set(key, [...(leaveByVp.get(key) ?? []), { start_date: String(r.start_date), end_date: String(r.end_date), status: "approved" }]);
  }
  const breakRows = await fetchAll<Raw>((from, to) =>
    supabase
      .from("attendance_breaks")
      .select("id, attendance_records(vp_id)")
      .is("ended_at", null)
      .order("id")
      .range(from, to) as unknown as Page<Raw>
  );
  const onBreak = new Set<string>();
  for (const b of breakRows) for (const rec of asArray(b.attendance_records as Raw | Raw[] | null)) onBreak.add(String(rec.vp_id));

  return vpRows.map((row) => {
    const vp = toVpRecord(row);
    const live = computeVpStatus({
      schedule: vp.schedule,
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
      .select("vp_id, clock_in_at, clock_out_at, client_id")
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
  const live = computeVpStatus({ schedule: vp.schedule, sessions, now, displayTz: ADMIN_TIMEZONE, leaveDates, onBreak: (br ?? []).length > 0 });

  const { data: tok } = await supabase.from("access_tokens").select("token_enc, created_at, last_used_at").eq("vp_id", id).is("revoked_at", null).maybeSingle();
  const link = tok ? { encrypted: tok.token_enc ? String(tok.token_enc) : null, createdAt: String(tok.created_at), lastUsedAt: tok.last_used_at ? String(tok.last_used_at) : null } : null;

  return { vp, sessions, live, lowerBound, today, viewStart, thisWeekStart, leave, leaveDates, link };
}

/* ------------------------------ Clients ------------------------------ */

export async function loadClients(): Promise<ClientRecord[]> {
  const supabase = await createClient();
  const rows = await fetchAll<Raw>((from, to) =>
    supabase
      .from("clients")
      .select(
        "id, company_name, contact_name, contact_email, contact_phone, logo_path, status, " +
          "client_vp_assignments(ended_at, vps(id, full_name, status))"
      )
      .is("client_vp_assignments.ended_at", null)
      .order("company_name")
      .order("id")
      .range(from, to) as unknown as Page<Raw>
  );

  return rows.map((r) => {
    const vps: ClientRecord["vps"] = [];
    for (const a of asArray(r.client_vp_assignments as Raw | Raw[] | null)) {
      for (const v of asArray(a.vps as Raw | Raw[] | null)) {
        vps.push({ id: String(v.id), full_name: String(v.full_name), status: String(v.status) });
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
    supabase.from("vps").select("id, full_name").eq("status", "active").order("full_name").order("id").range(from, to) as unknown as Page<Raw>
  );
  return rows.map((r) => ({ id: String(r.id), full_name: String(r.full_name) }));
}

/* ------------------------------ One client (the page opened from the Clients tab) ------------------------------ */

export type ClientProfileVp = {
  vp: VpRecord;
  hiredOn: string; // when this VP started with THIS client (YYYY-MM-DD)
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
        .select("vp_id, clock_in_at, clock_out_at, client_id")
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
        const live = computeVpStatus({ schedule: vp.schedule, sessions, now, displayTz: ADMIN_TIMEZONE, leaveDates, onBreak: onBreak.has(vp.id) });
        const hiredOn = vp.clients.find((l) => l.id === id)?.started_at ?? localDateKey(new Date(vp.createdAt), vp.timezone);
        return { vp, hiredOn, sessions, live, leave, leaveDates };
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
  attachments: LeaveAttachment[];
};

// status = "pending" | "approved" | "denied" | "cancelled" | "all"
export async function loadLeaveBoard(status: string): Promise<LeaveBoardRow[]> {
  const supabase = await createClient();
  let query = supabase
    .from("leave_requests")
    .select(
      "id, vp_id, start_date, end_date, days, status, note, decision_note, decided_by_name, decided_at, created_at, " +
        "vps(full_name, photo_path), leave_types(name), leave_attachments(id, file_name, mime_type, size_bytes, storage_path)"
    )
    .order("created_at", { ascending: false })
    .limit(300);
  if (["pending", "approved", "denied", "cancelled"].includes(status)) query = query.eq("status", status);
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
