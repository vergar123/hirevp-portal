// Everything a CLIENT can see or do through their private link. Same idea as lib/vp-api.ts: the browser never talks
// to the database; these server-side calls use the PUBLIC key plus the client's secret link, and the database
// functions (migration 5) decide what that link allows. A client only ever reaches their own VPs and their own hours.

import { computeVpStatus, expandLeaveDates, type Session, type VpSchedule, type VpStatus } from "./schedule";
import { isPlausibleToken } from "./token";
import { isLinkError, vpRpc } from "./vp-api";

export type ClientVp = {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  timezone: string;
  photo_path: string | null;
  work_days: number[];
  shift_start: string | null;
  shift_end: string | null;
  created_at: string;
  employment_type?: "full_time" | "part_time";
  hired_on: string; // YYYY-MM-DD, when the VP started with THIS client
  open_session: { id: string; clock_in_at: string } | null;
  on_break: boolean;
};

export type ClientOverview = {
  client: { id: string; company_name: string; contact_name: string | null; contact_email: string | null; contact_phone: string | null; logo_path: string | null };
  vps: ClientVp[];
  unread: number;
  now: string;
};

export type ClientLeaveRequest = {
  id: string;
  type_name: string;
  start_date: string;
  end_date: string;
  days: number;
  half_day?: boolean;
  status: "pending" | "approved" | "denied" | "cancelled";
  note: string | null;
  decision_note: string | null;
  decided_by_name: string | null;
  created_at: string;
  pay_kind: "paid" | "unpaid" | null;
  pay_label: "PTO" | "UTO" | null;
  pay_by_client: boolean; // Birthday: the client chooses Paid or Unpaid when approving
  uses_credits: boolean;
  attachment_count: number;
};

export type ClientLeave = { vp_id: string; year: number; period_start?: string | null; total: number; used: number; pending: number; remaining: number; requests: ClientLeaveRequest[] };
export type ClientNotification = { id: string; title: string; body: string | null; created_at: string; read: boolean };

export const scheduleOfVp = (v: Pick<ClientVp, "timezone" | "work_days" | "shift_start" | "shift_end"> & { schedule_type?: string }): VpSchedule => ({
  timezone: v.timezone,
  workDays: v.work_days.map(Number),
  shiftStart: v.shift_start,
  shiftEnd: v.shift_end,
  flexible: v.schedule_type === "flexible",
});

type SessionRow = { vp_id: string; id: string; clock_in_at: string; clock_out_at: string | null; no_clock_out?: boolean };

// Clock records of the client's VPs, grouped by VP. The database only returns hours worked for THIS client.
export async function loadClientSessions(token: string, from: Date, to: Date): Promise<Map<string, Session[]>> {
  const rows = await vpRpc<SessionRow[]>("client_sessions", { p_token: token, p_from: from.toISOString(), p_to: to.toISOString() });
  const byVp = new Map<string, Session[]>();
  for (const r of rows) {
    const list = byVp.get(r.vp_id) ?? [];
    list.push({ clockIn: new Date(r.clock_in_at), clockOut: r.clock_out_at ? new Date(r.clock_out_at) : null, noClockOut: r.no_clock_out === true });
    byVp.set(r.vp_id, list);
  }
  return byVp;
}

export type ClientVpState = {
  vp: ClientVp;
  status: VpStatus;
  sessions: Session[];
  leave: ClientLeave;
  working: boolean;
  pendingRequests: number;
};

export type ClientHome = {
  overview: ClientOverview;
  notifications: ClientNotification[];
  vps: ClientVpState[];
  now: Date;
};

const EMPTY_LEAVE = (vpId: string): ClientLeave => ({ vp_id: vpId, year: new Date().getUTCFullYear(), total: 0, used: 0, pending: 0, remaining: 0, requests: [] });

// null = the link is not valid (unknown, revoked, expired, or the client is not active)
export async function loadClientHome(token: string, lookbackDays = 4): Promise<ClientHome | null> {
  if (!isPlausibleToken(token)) return null;
  try {
    const overview = await vpRpc<ClientOverview>("client_overview", { p_token: token });
    const now = new Date();
    const [sessionsByVp, leaves, notifications] = await Promise.all([
      loadClientSessions(token, new Date(now.getTime() - lookbackDays * 86_400_000), new Date(now.getTime() + 86_400_000)),
      vpRpc<ClientLeave[]>("client_leave_overview", { p_token: token }),
      vpRpc<ClientNotification[]>("client_notifications", { p_token: token }),
    ]);
    const leaveByVp = new Map(leaves.map((l) => [l.vp_id, l]));
    const vps: ClientVpState[] = overview.vps.map((vp) => {
      const sessions = sessionsByVp.get(vp.id) ?? [];
      const leave = leaveByVp.get(vp.id) ?? EMPTY_LEAVE(vp.id);
      const schedule = scheduleOfVp(vp);
      const status = computeVpStatus({
        schedule,
        sessions,
        now,
        displayTz: vp.timezone,
        leaveDates: expandLeaveDates(leave.requests, schedule.workDays),
        onBreak: vp.on_break,
      });
      return { vp, status, sessions, leave, working: status.kind === "ontime" || status.kind === "late", pendingRequests: leave.requests.filter((r) => r.status === "pending").length };
    });
    // working first, then by name
    vps.sort((a, b) => Number(b.working) - Number(a.working) || a.vp.full_name.localeCompare(b.vp.full_name));
    return { overview, notifications, vps, now };
  } catch (e) {
    if (isLinkError(e)) return null;
    throw e;
  }
}
