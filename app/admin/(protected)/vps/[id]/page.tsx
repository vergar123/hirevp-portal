import Link from "next/link";
import { TimeLogLegend } from "@/app/_components/time-log-legend";
import { notFound } from "next/navigation";
import { ADMIN_TIMEZONE, ADMIN_TIMEZONE_LABEL } from "@/lib/attendance-rules";
import { DismissButton } from "../../notifications/dismiss-button";
import { loadAlerts, loadLeaveTypes, loadVpEntries, loadVpProfile, type TimeEntry } from "@/lib/data";
import { formatMinutesHHMM } from "@/lib/duration";
import {
  addDaysKey,
  buildWeekLogMulti,
  scheduleLabel,
  sessionsForDayMulti,
  clockLabel,
  expandHalfDates,
  expandLeavePay,
  parseDateKey,
  weekStartKey,
  weekTotalMinutes,
  type Session,
  type VpStatus,
} from "@/lib/schedule";
import { isUuid } from "@/lib/validation";
import { needsAttention } from "@/lib/vp-display";
import { lateMessage, overdueMessage, staleMessage, whatsappUrl } from "@/lib/whatsapp";
import {
  ArrowLeftIcon,
  BriefcaseIcon,
  ChatIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  DownloadIcon,
  MailIcon,
  PencilIcon,
  PhoneIcon,
  PlusIcon,
  CalendarIcon,
} from "../../icons";
import { LoadError } from "../../load-error";
import { inCurrentPeriod } from "@/lib/leave-period";
import { Avatar } from "@/app/_components/avatar";
import { UrlDialog } from "@/app/_components/url-dialog";
import { appOrigin } from "@/lib/app-url";
import { clientSchedules, loadClients } from "@/lib/data";
import { decryptToken } from "@/lib/token";
import { getTimeZones } from "@/lib/validation";
import { ArchiveDialog } from "@/app/admin/archive-dialog";
import { AddLeave } from "./add-leave";
import { CreditControls } from "./credit-controls";
import { DayCell } from "./day-cell";
import { EntriesForm } from "./entries-form";
import { TimeCalendar } from "./time-calendar";
import { LeaveTable, type LeaveRowView } from "../../time-off/leave-table";
import { LinkControls } from "../link-controls";
import { VpModal } from "../vp-modal";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/* ==========================================================================
   TIME LOG RULES: the wording and colors live here
   (the minutes rules, like the 24-hour limit, live in lib/attendance-rules.ts)
   ========================================================================== */

// "2026-11-18" -> "Nov 18"
function shortDate(key: string): string {
  const p = parseDateKey(key);
  return p ? `${MONTHS[p.m - 1]} ${p.d}` : key;
}

// "2026-10-07" -> "10/7/2026"
function usDate(isoDate: string): string {
  const p = parseDateKey(isoDate.slice(0, 10));
  return p ? `${p.m}/${p.d}/${p.y}` : isoDate;
}

// Buttons for features that come later: visible, but clearly not clickable yet
function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
}

function StatusBanner({ d, clientLabel }: { d: VpStatus; clientLabel: string | null }) {
  const base = "flex flex-col items-center justify-center rounded-2xl px-4 py-5 text-center text-white shadow-sm";
  if (d.kind === "ontime" || d.kind === "late") {
    return (
      <div className={`${base} ${d.onBreak ? "bg-amber-500" : "bg-green-600"}`}>
        <span className="flex items-center gap-2 text-lg font-semibold">
          <span className="h-2.5 w-2.5 rounded-full bg-white" />
          {d.onBreak ? "BREAK" : "Working"}
        </span>
        <span className="text-sm opacity-90">{clientLabel ? `on ${clientLabel}` : "No client yet"}</span>
      </div>
    );
  }
  if (d.kind === "overdue") {
    return (
      <div className={`${base} bg-red-600`}>
        <span className="text-lg font-semibold">Not clocked in</span>
        <span className="text-sm opacity-90">due {d.shift}</span>
      </div>
    );
  }
  if (d.kind === "stale") {
    return (
      <div className={`${base} bg-red-600`}>
        <span className="text-lg font-semibold">No clock-out recorded</span>
        <span className="text-sm opacity-90">clocked in {d.since}</span>
      </div>
    );
  }
  return (
    <div className={`${base} bg-gray-200 !text-gray-600`}>
      <span className="text-lg font-semibold">{d.kind === "unscheduled" ? "No schedule set" : d.kind === "flexible" ? "Flexible schedule" : "Idle"}</span>
      <span className="text-sm">
        {d.kind === "done" ? "Shift completed" : d.kind === "soon" && d.shift ? `Shift starts (${d.shift})` : ""}
      </span>
    </div>
  );
}

export default async function VpProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  if (!isUuid(id)) notFound();

  const now = new Date();
  let profile;
  let vpAlerts: Awaited<ReturnType<typeof loadAlerts>> = [];
  let leaveTypes: Awaited<ReturnType<typeof loadLeaveTypes>> = [];
  try {
    [profile, vpAlerts, leaveTypes] = await Promise.all([loadVpProfile(id, now, first(sp.week)), loadAlerts(), loadLeaveTypes()]);
    vpAlerts = vpAlerts.filter((a) => a.vp_id === id && !a.dismissed);
  } catch (error) {
    return <LoadError error={error} />;
  }
  if (!profile) notFound();

  const { vp, sessions, live: d, lowerBound, viewStart, thisWeekStart } = profile;
  const viewingThisWeek = viewStart === thisWeekStart;

  const leavePay = expandLeavePay(profile.leave.requests, vp.schedule.workDays);
  const logArgs = { schedules: clientSchedules(vp), fallback: vp.schedule, sessions, now, lowerBound, leaveDates: profile.leaveDates, leavePay, halfDates: expandHalfDates(profile.leave.requests) };
  const log = buildWeekLogMulti({ ...logArgs, weekStart: viewStart });
  const thisWeekMinutes = weekTotalMinutes(
    viewingThisWeek ? log : buildWeekLogMulti({ ...logArgs, weekStart: thisWeekStart })
  );

  const fullDay = d.shiftMinutes;
  const clientLabel =
    vp.clients.length === 0
      ? null
      : (vp.clients[0].company_name) + (vp.clients.length > 1 ? ` +${vp.clients.length - 1}` : "");

  const attention = needsAttention(d.kind);
  const message =
    d.kind === "overdue"
      ? overdueMessage(vp.full_name, d.shift)
      : d.kind === "stale"
        ? staleMessage(vp.full_name, d.since ?? "")
        : lateMessage(vp.full_name, d.shift, d.lateMinutes ?? 0);
  // WHATSAPP_TEST_NUMBER (in .env.local) sends every chat to YOUR number while you are testing
  const whatsapp = attention ? whatsappUrl(process.env.WHATSAPP_TEST_NUMBER || vp.phone || "", message) : null;

  const weekHref = (key: string) => `/admin/vps/${id}?week=${key}`;
  const rangeLabel = `${shortDate(viewStart)} - ${shortDate(addDaysKey(viewStart, 6))}`;

  const leave = profile.leave;
  // every pending request counts here (also types that do not use credits, e.g. Holiday Off)
  const pendingDays = leave.requests.filter((r) => r.status === "pending").reduce((n, r) => n + Number(r.days), 0);
  const editOpen = first(sp.edit) === "1";
  const token = profile.link?.encrypted ? decryptToken(profile.link.encrypted) : null;
  const linkUrl = token ? `${await appOrigin()}/vp/${token}` : null;
  const shownRequests = inCurrentPeriod(leave.requests, leave.period_start);
  const olderCount = leave.requests.length - shownRequests.length;
  const leaveRows: LeaveRowView[] = shownRequests.map((r) => ({ id: r.id, vpId: vp.id, type_name: r.type_name, start_date: r.start_date, end_date: r.end_date, days: r.days, status: r.status, note: r.note, decision_note: r.decision_note, decided_by_name: r.decided_by_name, created_at: r.created_at, pay_kind: r.pay_kind, pay_by_client: r.pay_by_client, uses_credits: r.uses_credits, delete_requested_at: r.delete_requested_at, delete_request_note: r.delete_request_note, attachments: r.attachments }));
  let clientOptions: { id: string; name: string }[] = [];
  if (editOpen) {
    try {
      const all = await loadClients();
      clientOptions = all
        .filter((c) => c.status === "active" || vp.clients.some((x) => x.id === c.id))
        .map((c) => ({ id: c.id, name: c.contact_name ? `${c.company_name} (${c.contact_name})` : c.company_name }));
    } catch (error) {
      return <LoadError error={error} />;
    }
  }

  /* ---- time entries: the pencil (Edit Time Entries) and the Time Log Calendar are both driven by the URL ---- */
  const validDay = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && parseDateKey(v) ? v : null);
  const entriesDay = validDay(first(sp.entries));
  const calMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(first(sp.cal)) ? first(sp.cal) : null;
  const calSelected = validDay(first(sp.cday));
  const url = (o: { cal?: string | null; cday?: string | null; entries?: string | null } = {}) => {
    const q = new URLSearchParams();
    if (!viewingThisWeek) q.set("week", viewStart);
    if (o.cal) q.set("cal", o.cal);
    if (o.cday) q.set("cday", o.cday);
    if (o.entries) q.set("entries", o.entries);
    const qs = q.toString();
    return `/admin/vps/${id}${qs ? `?${qs}` : ""}`;
  };
  const monthKeyOf = (dayKey: string) => dayKey.slice(0, 7);
  const shiftMonth = (month: string, by: number) => {
    const [yy, mm] = month.split("-").map(Number);
    const t = new Date(Date.UTC(yy, mm - 1 + by, 1));
    return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`;
  };

  let rangeFrom = addDaysKey(viewStart, -3);
  let rangeTo = addDaysKey(viewStart, 10);
  const gridStart = calMonth ? weekStartKey(`${calMonth}-01`) : null;
  if (gridStart) {
    rangeFrom = [rangeFrom, addDaysKey(gridStart, -3)].sort()[0];
    rangeTo = [rangeTo, addDaysKey(gridStart, 45)].sort().reverse()[0];
  }
  if (entriesDay) {
    rangeFrom = [rangeFrom, addDaysKey(entriesDay, -3)].sort()[0];
    rangeTo = [rangeTo, addDaysKey(entriesDay, 3)].sort().reverse()[0];
  }
  let entries: TimeEntry[] = [];
  try {
    entries = await loadVpEntries(id, vp.timezone, rangeFrom, rangeTo);
  } catch (error) {
    return <LoadError error={error} />;
  }
  const entryById = new Map(entries.map((e) => [e.id, e]));
  const entrySessions: Session[] = entries.map((e) => ({ id: e.id, clockIn: new Date(e.clockIn), clockOut: e.clockOut ? new Date(e.clockOut) : null, clientId: e.clientId, noClockOut: e.noClockOut }));
  const entriesOnDay = (key: string): TimeEntry[] =>
    sessionsForDayMulti(clientSchedules(vp), vp.schedule, entrySessions, key).map((s) => entryById.get(s.id ?? "")).filter((e): e is TimeEntry => Boolean(e));
  const clientNames: Record<string, string> = Object.fromEntries(vp.clients.map((c) => [c.id, c.company_name]));
  const calWeeks = gridStart ? Array.from({ length: 6 }, (_, i) => buildWeekLogMulti({ ...logArgs, sessions: entrySessions, weekStart: addDaysKey(gridStart, i * 7) })) : [];
  const calEntries: Record<string, TimeEntry[]> = {};
  for (const wk of calWeeks) for (const dd of wk) calEntries[dd.key] = entriesOnDay(dd.key);
  const entriesCloseHref = calMonth ? url({ cal: calMonth, cday: entriesDay }) : url();
  const dayTitle = (key: string) => {
    const pp = parseDateKey(key);
    return pp ? new Date(Date.UTC(pp.y, pp.m - 1, pp.d)).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : key;
  };

  const card = "rounded-2xl bg-white shadow-md ring-1 ring-slate-100";

  return (
    <div className="space-y-4">
      <Link
        href="/admin/vps"
        aria-label="Back to virtual professionals"
        className="inline-flex h-10 w-10 items-center justify-center rounded-full text-gray-600 transition hover:bg-blue-50 hover:text-blue-700"
      >
        <ArrowLeftIcon className="h-5 w-5" />
      </Link>

      {vpAlerts.length > 0 && (
        <div className="space-y-2" role="region" aria-label="Needs your attention">
          {vpAlerts.map((a) => (
            <div key={a.kind + (a.request_id ?? "")} className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
              <span className="font-semibold">{a.title}</span>
              <span className="text-red-800">{a.body}</span>
              <DismissButton alertKey={a.key} className="text-red-800" />
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
        {/* ------------------------------ left column ------------------------------ */}
        <div className="space-y-4">
          <section className={card}>
            <div className="flex items-center gap-4 p-6">
              <Avatar name={vp.full_name} photoUrl={vp.photoPath ? `/admin/files/${vp.photoPath}` : null} size="lg" />
              <div className="min-w-0">
                <h1 className="text-2xl font-semibold leading-tight">{vp.full_name}</h1>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${vp.employmentType === "part_time" ? "bg-slate-200 text-gray-800" : "bg-sky-100 text-sky-800"}`}>{vp.employmentType === "part_time" ? "Part-time" : "Full-time"}</span>
                  {!vp.timeOffEnabled && <span className="rounded-full bg-gray-200 px-2.5 py-0.5 text-xs font-semibold text-gray-700">Time off turned off</span>}
                </div>
              </div>
            </div>

            <div className="space-y-3 border-t border-slate-100 px-6 py-4 text-sm text-gray-700">
              <div className="flex items-center gap-3">
                <MailIcon className="h-4 w-4 shrink-0 text-gray-400" />
                <span className="truncate">{vp.email}</span>
              </div>
              <div className="flex items-center gap-3">
                <PhoneIcon className="h-4 w-4 shrink-0 text-gray-400" />
                <span>{vp.phone ?? "No phone on file"}</span>
              </div>
              <div className="flex items-center gap-3">
                <ClockIcon className="h-4 w-4 shrink-0 text-gray-400" />
                <span>{d.window ? `Shift ${d.window} (${ADMIN_TIMEZONE_LABEL})` : "No shift set"}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 divide-x divide-slate-100 border-t border-slate-100 py-5 text-center">
              <div>
                <div className="text-2xl font-semibold tabular-nums">
                  {formatMinutesHHMM(Math.round(d.hoursToday * 60))}
                </div>
                <div className="text-sm text-gray-500">Today</div>
              </div>
              <div>
                <div className="text-2xl font-semibold tabular-nums">{formatMinutesHHMM(thisWeekMinutes)}</div>
                <div className="text-sm text-gray-500">This week</div>
              </div>
            </div>

            <div className="space-y-3 border-t border-slate-100 px-6 py-4">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-600">Clients</h2>
              {vp.clients.length === 0 ? (
                <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-gray-500">No clients assigned yet</p>
              ) : (
                vp.clients.map((c) => (
                  <div key={c.id} className="flex items-center gap-3 rounded-xl bg-slate-50 px-4 py-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-gray-500 shadow-sm">
                      <BriefcaseIcon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{c.company_name}</div>
                      <div className="text-xs text-gray-500">Hired on {usDate(c.hired_on ?? vp.hiredOn)}</div>
                      <div className="text-xs text-gray-500">Schedule: {scheduleLabel(c.schedule, c.weeklyHours)}</div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex gap-2 border-t border-slate-100 p-6">
              <Link
                href={`/admin/vps/${id}?edit=1`}
                className="inline-flex items-center justify-center rounded-lg border border-blue-600 px-4 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-50"
              >
                Edit
              </Link>
              <div className="min-w-0 flex-1">
                <LinkControls vpId={id} url={linkUrl} />
              </div>
            </div>
            <div className="border-t border-slate-100 px-6 py-4">
              <ArchiveDialog
                kind="vp"
                id={id}
                archived
                buttonLabel="Archive this VP"
                buttonClassName="cursor-pointer rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 transition hover:bg-red-50"
                title={`Archive ${vp.full_name}?`}
                message="The VP disappears from the lists, searches, client pages and exports, and their dashboard link stops working. Nothing is deleted: restore them any time from Archives."
                afterHref="/admin/vps"
              />
            </div>
            {profile.link && !linkUrl && (
              <p className="px-6 pb-4 text-xs text-amber-700">The saved link can&apos;t be read (the encryption key changed). Use &quot;Replace link&quot; to make a new one.</p>
            )}
            {profile.link?.lastUsedAt && (
              <p className="px-6 pb-4 text-xs text-gray-500">Link last opened {new Date(profile.link.lastUsedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: ADMIN_TIMEZONE })}</p>
            )}
          </section>

          <StatusBanner d={d} clientLabel={clientLabel} />

          {attention &&
            (whatsapp ? (
              <a
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 rounded-xl border border-green-600 bg-white px-4 py-3 text-sm font-medium text-green-700 transition hover:bg-green-600 hover:text-white hover:shadow-sm"
              >
                <ChatIcon className="h-4 w-4" />
                Message {vp.full_name.split(" ")[0]} on WhatsApp
              </a>
            ) : (
              <span className="flex cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-gray-200 px-4 py-3 text-sm text-gray-400">
                <ChatIcon className="h-4 w-4" />
                No valid WhatsApp number
              </span>
            ))}
        </div>

        {/* ------------------------------ right column ------------------------------ */}
        <div className="space-y-6">
          <section className={card}>
            <div className="flex items-center justify-between p-5">
              <h2 className="text-xl font-semibold">Schedule</h2>
              <Link
                href={`/admin/export?vp=${id}`}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-blue-600 px-4 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-50"
              >
                <DownloadIcon className="h-4 w-4" />
                Export VP Data
              </Link>
            </div>

            <div className="border-t border-slate-100">
              <div className="flex items-center justify-between px-5 py-4">
                <h3 className="text-lg font-semibold">Time log</h3>
                <div className="flex items-center gap-2 text-sm">
                  {!viewingThisWeek && (
                    <Link
                      href={`/admin/vps/${id}`}
                      className="mr-2 rounded-lg px-3 py-1 text-blue-700 transition hover:bg-blue-50"
                    >
                      This week
                    </Link>
                  )}
                  <Link
                    href={url({ cal: monthKeyOf(addDaysKey(viewStart, 3)) })}
                    aria-label="Open the time log calendar"
                    title="Time Log Calendar"
                    className="mr-1 rounded-lg p-1.5 text-gray-600 transition hover:bg-blue-50 hover:text-blue-700"
                  >
                    <CalendarIcon className="h-5 w-5" />
                  </Link>
                  <Link
                    href={weekHref(addDaysKey(viewStart, -7))}
                    aria-label="Previous week"
                    className="rounded-lg p-1.5 text-gray-600 transition hover:bg-blue-50 hover:text-blue-700"
                  >
                    <ChevronLeftIcon className="h-4 w-4" />
                  </Link>
                  <span className="min-w-32 text-center font-medium">{rangeLabel}</span>
                  <Link
                    href={weekHref(addDaysKey(viewStart, 7))}
                    aria-label="Next week"
                    className="rounded-lg p-1.5 text-gray-600 transition hover:bg-blue-50 hover:text-blue-700"
                  >
                    <ChevronRightIcon className="h-4 w-4" />
                  </Link>
                </div>
              </div>

              <TimeLogLegend />
              <div className="grid grid-cols-7 bg-slate-50 text-center text-sm">
                {log.map((day) => (
                  <div key={day.key} className="py-3">
                    <div className="font-semibold text-gray-800">{DAY_NAMES[day.dow]}</div>
                    <div
                      className={
                        day.isToday
                          ? "mx-auto mt-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white"
                          : "mt-0.5 text-xs text-gray-500"
                      }
                    >
                      {day.day}
                    </div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 text-center">
                {log.map((day) => {
                  const canEdit = day.key <= profile.today; // nothing to correct in the future
                  const dayEntries = canEdit ? entriesOnDay(day.key) : [];
                  const fmt = (iso: string) => clockLabel(new Date(iso), vp.timezone);
                  return (
                    <div key={day.key} className="group relative flex flex-col items-center justify-center gap-1 px-1 py-4">
                      <DayCell day={day} fullDay={fullDay} />
                      {canEdit && (
                        <>
                          <Link
                            href={url({ entries: day.key })}
                            aria-label={`${dayEntries.length ? "Edit" : "Add"} time entries for ${shortDate(day.key)}`}
                            className="absolute inset-0 z-10 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
                          />
                          <span className="pointer-events-none absolute right-1.5 top-1.5 z-20 hidden rounded-md bg-white p-1 text-blue-700 shadow ring-1 ring-slate-200 group-hover:block group-focus-within:block">
                            {dayEntries.length ? <PencilIcon className="h-3.5 w-3.5" /> : <PlusIcon className="h-3.5 w-3.5" />}
                          </span>
                          <div className="pointer-events-none absolute left-1/2 top-full z-30 mt-1 hidden w-52 -translate-x-1/2 rounded-lg bg-white p-3 text-left text-xs shadow-xl ring-1 ring-slate-200 group-hover:block">
                            {dayEntries.length === 0 ? (
                              <div className="text-gray-700">No entries. Click to add the hours.</div>
                            ) : (
                              dayEntries.map((e) => (
                                <div key={e.id} className="mb-1 last:mb-0">
                                  <div className="font-semibold tabular-nums text-gray-900">{fmt(e.clockIn)} - {e.clockOut ? fmt(e.clockOut) : "working"}</div>
                                  {e.breaks.length > 0 && <div className="text-amber-700">{e.breaks.length} break{e.breaks.length > 1 ? "s" : ""}</div>}
                                  {e.editedAt && <div className="text-blue-700">{e.addedByAdmin ? "Added" : "Edited"}{e.editedByName ? ` by ${e.editedByName}` : ""}</div>}
                                </div>
                              ))
                            )}
                            <div className="mt-1 text-gray-600">Click to edit entry</div>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="border-t border-slate-100 px-5 py-3 text-xs text-gray-500">
                Orange = under {formatMinutesHHMM(fullDay)} (undertime) · Red = no hours or no clock-out · Late =
                clocked in after the shift start · Working = still clocked in · BREAK time is not counted · PTO = paid time off · UTO = unpaid time off
              </p>
            </div>
          </section>

          <section className={card}>
            <div className="flex items-center justify-between p-5">
              <h2 className="text-xl font-semibold">Time off <span className="text-sm font-normal text-gray-500">since {usDate(leave.period_start ?? vp.hiredOn)}</span></h2>
              <div className="flex flex-wrap items-center gap-2">
                {vp.timeOffEnabled && <AddLeave vpId={id} vpName={vp.full_name} types={leaveTypes} />}
                <CreditControls vpId={id} vpName={vp.full_name} total={leave.total} used={leave.used} />
                <Link
                  href={`/admin/vps/${id}/credits`}
                  className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-slate-50"
                >
                  Credits history
                </Link>
              </div>
            </div>
            <div className="border-t border-slate-100 p-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ["Total", leave.total],
                  ["Used", leave.used],
                  ["Remaining", leave.remaining],
                  ["Pending", pendingDays],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl bg-slate-50 py-4 text-center">
                    <div className="text-2xl font-semibold">{value}</div>
                    <div className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</div>
                  </div>
                ))}
              </div>
              <div className="mt-5 text-center text-sm text-gray-600">
                {leave.used}/{leave.total} days
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-blue-600" style={{ width: `${leave.total > 0 ? Math.min(100, (leave.used / leave.total) * 100) : 0}%` }} />
              </div>
            </div>
            <div className="border-t border-slate-100">
              <LeaveTable rows={leaveRows} showVp={false} />
              {olderCount > 0 && (
                <p className="border-t border-slate-100 px-5 py-3 text-xs text-gray-500">
                  {olderCount} earlier leave{olderCount === 1 ? " is" : "s are"} from before {usDate(leave.period_start ?? "")} and kept in the{" "}
                  <Link href={`/admin/vps/${id}/credits`} className="font-medium text-blue-700 underline">Credits history</Link>.
                </p>
              )}
            </div>
          </section>
        </div>
      </div>

      {editOpen && (
        <VpModal
          key={`edit-${vp.id}`}
          open
          closeHref={`/admin/vps/${id}`}
          clients={clientOptions}
          zones={getTimeZones()}
          initial={{
            id: vp.id,
            fullName: vp.full_name,
            email: vp.email,
            phone: vp.phone ?? "",
            timezone: vp.timezone,
            workDays: vp.schedule.workDays,
            shiftStart: (vp.schedule.shiftStart ?? "").slice(0, 5),
            shiftEnd: (vp.schedule.shiftEnd ?? "").slice(0, 5),
            scheduleType: vp.schedule.flexible ? "flexible" : "fixed",
            weeklyHours: vp.weeklyHours != null ? String(vp.weeklyHours) : "40",
            status: vp.status,
            employmentType: vp.employmentType,
            hiredOn: vp.hiredOn,
            timeOffEnabled: vp.timeOffEnabled,
            clientIds: vp.clients.map((c) => c.id),
            clientCfg: Object.fromEntries(
              vp.clients.map((c) => [
                c.id,
                {
                  hiredOn: c.hired_on ?? vp.hiredOn,
                  scheduleType: c.schedule.flexible ? "flexible" : "fixed",
                  workDays: c.schedule.workDays,
                  shiftStart: (c.schedule.shiftStart ?? "").slice(0, 5),
                  shiftEnd: (c.schedule.shiftEnd ?? "").slice(0, 5),
                  weeklyHours: c.weeklyHours != null ? String(c.weeklyHours) : "40",
                },
              ])
            ),
            photoUrl: vp.photoPath ? `/admin/files/${vp.photoPath}` : null,
          }}
        />
      )}
      <UrlDialog open={calMonth !== null && !entriesDay} closeHref={url()} title="Time Log Calendar" maxWidth="max-w-5xl">
        {calMonth !== null && !entriesDay && (
          <TimeCalendar
            month={calMonth}
            weeks={calWeeks}
            fullDay={fullDay}
            selected={calSelected ?? (monthKeyOf(profile.today) === calMonth ? profile.today : `${calMonth}-01`)}
            entriesByDay={calEntries}
            clientNames={clientNames}
            tz={vp.timezone}
            today={profile.today}
            hrefs={{
              prev: url({ cal: shiftMonth(calMonth, -1) }),
              next: url({ cal: shiftMonth(calMonth, 1) }),
              thisMonth: url({ cal: monthKeyOf(profile.today) }),
              day: (key) => url({ cal: calMonth, cday: key }),
              edit: (key) => url({ cal: calMonth, cday: key, entries: key }),
            }}
          />
        )}
      </UrlDialog>
      <UrlDialog open={entriesDay !== null && entriesDay <= profile.today} closeHref={entriesCloseHref} title={entriesDay ? `Edit Time Entries - ${dayTitle(entriesDay)}` : "Edit Time Entries"} maxWidth="max-w-2xl">
        {entriesDay !== null && entriesDay <= profile.today && (
          <EntriesForm
            key={entriesDay}
            vpId={id}
            tz={vp.timezone}
            dayKey={entriesDay}
            entries={entriesOnDay(entriesDay)}
            clients={vp.clients.map((c) => ({ id: c.id, name: c.company_name }))}
            defaultIn={(vp.schedule.shiftStart ?? "09:00").slice(0, 5)}
            defaultOut={(vp.schedule.shiftEnd ?? "17:00").slice(0, 5)}
            closeHref={entriesCloseHref}
          />
        )}
      </UrlDialog>
    </div>
  );
}
