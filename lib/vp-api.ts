// Everything a VP can see or do through their private link. The browser never talks to the database
// directly: these server-side calls use the PUBLIC key plus the VP's secret link, and the database
// functions (see migration 4) decide what that link allows. A VP can only ever reach their own data.

import { createClient } from "@supabase/supabase-js";
import { computeMultiStatus, type ClientSchedule, type Session, type VpSchedule, type VpStatus } from "./schedule";
import { isPlausibleToken } from "./token";

export type VpClient = {
  id: string;
  company_name: string;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  logo_path: string | null;
  started_at: string;
  hired_on?: string | null;
  schedule_type?: "fixed" | "flexible" | null;
  work_days?: number[] | null;
  shift_start?: string | null;
  shift_end?: string | null;
  weekly_hours?: number | null;
};

export type VpOverview = {
  vp: {
    id: string;
    full_name: string;
    email: string;
    timezone: string;
    photo_path: string | null;
    work_days: number[];
    shift_start: string | null;
    shift_end: string | null;
    created_at: string;
    employment_type?: "full_time" | "part_time";
    time_off_enabled?: boolean;
    schedule_type?: "fixed" | "flexible";
    weekly_hours?: number | null;
  };
  clients: VpClient[];
  open_session: { id: string; clock_in_at: string; client_id: string | null } | null;
  open_break: { started_at: string } | null;
  unread: number;
  now: string;
};

export type VpNotification = { id: string; title: string; body: string | null; created_at: string; read: boolean };

export class VpApiError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

function anonClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function vpRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await anonClient().rpc(fn, args);
  if (error) throw new VpApiError(error.message, error.code);
  return data as T;
}

export const isLinkError = (e: unknown) => e instanceof VpApiError && e.code === "PT401";

// What to tell the VP when something fails
export function vpErrorMessage(e: unknown): string {
  if (isLinkError(e)) return "This link is no longer valid. Ask VP Care for a new one.";
  if (e instanceof VpApiError && ["PT409", "PT422", "PT403", "PT404", "22023", "23P01", "23514"].includes(e.code ?? "")) return e.message.charAt(0).toUpperCase() + e.message.slice(1) + (e.message.endsWith(".") ? "" : ".");
  console.error("VP action failed:", e);
  return "Something went wrong. Please try again.";
}

export const scheduleOf = (vp: VpOverview["vp"]): VpSchedule => ({
  timezone: vp.timezone,
  workDays: vp.work_days.map(Number),
  shiftStart: vp.shift_start,
  shiftEnd: vp.shift_end,
  flexible: vp.schedule_type === "flexible",
});

// each client's own schedule for this VP (a client row without one follows the VP's schedule)
export const clientSchedulesOf = (o: Pick<VpOverview, "vp" | "clients">): ClientSchedule[] =>
  o.clients.map((c) => {
    const base = scheduleOf(o.vp);
    const own: VpSchedule = c.schedule_type
      ? { timezone: o.vp.timezone, workDays: (c.work_days ?? base.workDays).map(Number), shiftStart: c.shift_start ?? null, shiftEnd: c.shift_end ?? null, flexible: c.schedule_type === "flexible" }
      : base;
    return { clientId: c.id, schedule: own, weeklyHours: c.weekly_hours != null ? Number(c.weekly_hours) : null };
  });

export const toSessions = (rows: { clock_in_at: string; clock_out_at: string | null; client_id: string | null; no_clock_out?: boolean }[]): Session[] =>
  rows.map((r) => ({ clockIn: new Date(r.clock_in_at), clockOut: r.clock_out_at ? new Date(r.clock_out_at) : null, clientId: r.client_id, noClockOut: r.no_clock_out === true }));

export async function loadSessions(token: string, from: Date, to: Date): Promise<Session[]> {
  const rows = await vpRpc<{ clock_in_at: string; clock_out_at: string | null; client_id: string | null; no_clock_out?: boolean }[]>("vp_sessions", {
    p_token: token,
    p_from: from.toISOString(),
    p_to: to.toISOString(),
  });
  return toSessions(rows);
}

export type VpHome = { overview: VpOverview; status: VpStatus; sessions: Session[]; notifications: VpNotification[]; now: Date };

// null = the link is not valid (unknown, revoked, expired, or the VP is not active)
export async function loadVpHome(token: string): Promise<VpHome | null> {
  if (!isPlausibleToken(token)) return null;
  try {
    const overview = await vpRpc<VpOverview>("vp_overview", { p_token: token });
    const now = new Date();
    const sessions = await loadSessions(token, new Date(now.getTime() - 4 * 86_400_000), new Date(now.getTime() + 86_400_000));
    const notifications = await vpRpc<VpNotification[]>("vp_notifications", { p_token: token });
    const status = computeMultiStatus({ schedules: clientSchedulesOf(overview), fallback: scheduleOf(overview.vp), sessions, now, displayTz: overview.vp.timezone, onBreak: Boolean(overview.open_break) });
    return { overview, status, sessions, notifications, now };
  } catch (e) {
    if (isLinkError(e)) return null;
    throw e;
  }
}
