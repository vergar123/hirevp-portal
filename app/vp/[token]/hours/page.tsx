import Image from "next/image";
import { TimeLogLegend } from "@/app/_components/time-log-legend";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/app/_components/avatar";
import { DayPill } from "@/app/_components/day-pill";
import { UrlDialog } from "@/app/_components/url-dialog";
import { formatMinutesHHMM } from "@/lib/duration";
import {
  addDaysKey,
  buildWeekLogMulti,
  scheduleLabel,
  sessionsForDayMulti,
  clockLabel,
  expandHalfDates,
  expandLeaveDates,
  expandLeavePay,
  localDateKey,
  parseDateKey,
  sessionMinutes,
  weekStartKey,
  weekTotalMinutes,
  zonedToInstant,
  type DayLog,
} from "@/lib/schedule";
import { clientSchedulesOf, loadSessions, loadVpHome, scheduleOf, vpRpc } from "@/lib/vp-api";
import {
  ArrowLeftIcon,
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  InfoIcon,
  MailIcon,
  PhoneIcon,
} from "../../../admin/(protected)/icons";
import { inCurrentPeriod } from "@/lib/leave-period";
import { CancelLeaveButton } from "./cancel-button";
import { RequestDeleteButton } from "./delete-request-button";
import { RequestLeaveForm } from "./request-form";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

type LeaveData = {
  year: number;
  enabled: boolean;
  period_start: string | null;
  total: number;
  used: number;
  pending: number;
  remaining: number;
  requests: { id: string; type_name: string; start_date: string; end_date: string; days: number; status: string; note: string | null; decision_note: string | null; decided_by_name: string | null; created_at: string; pay_kind: "paid" | "unpaid" | null; pay_label: "PTO" | "UTO" | null; uses_credits: boolean; delete_requested_at: string | null; attachments: { id: string }[] }[];
  types: { id: string; name: string; description: string | null; uses_credits: boolean; pay_kind: string }[];
};

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? (v[0] ?? "") : (v ?? ""));
const dateLabel = (key: string) => {
  const p = parseDateKey(key);
  return p ? `${MONTHS[p.m - 1]} ${p.d}, ${p.y}` : key;
};
const shortDate = (key: string) => {
  const p = parseDateKey(key);
  return p ? `${MONTHS[p.m - 1]} ${p.d}` : key;
};
const STATUS_STYLE: Record<string, string> = {
  approved: "bg-green-600 text-white",
  pending: "bg-amber-100 text-amber-800",
  denied: "bg-red-100 text-red-700",
  cancelled: "bg-gray-200 text-gray-600",
};


export default async function VpHoursPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const sp = await searchParams;
  const home = await loadVpHome(token);
  if (!home) notFound();
  const { overview, status, now } = home;
  const { vp, clients } = overview;
  const tz = vp.timezone;
  const schedule = scheduleOf(vp);
  const schedules = clientSchedulesOf(overview);
  const forDay = (key: string) => sessionsForDayMulti(schedules, schedule, sessions, key);

  const today = localDateKey(now, tz);
  const weekParam = first(sp.week);
  const viewStart = weekStartKey(parseDateKey(weekParam) ? weekParam : today);
  const thisWeekStart = weekStartKey(today);

  // calendar (a month) and the selected day, both from the URL
  const calParam = /^\d{4}-\d{2}$/.test(first(sp.cal)) ? first(sp.cal) : "";
  const calOpen = calParam !== "" && parseDateKey(calParam + "-01") !== null;
  const calFirst = calOpen ? calParam + "-01" : today.slice(0, 7) + "-01";
  const calStart = weekStartKey(calFirst);
  const selected = parseDateKey(first(sp.date)) ? first(sp.date) : "";
  const requestOpen = first(sp.request) === "1";

  const oldest = [viewStart, thisWeekStart, ...(calOpen ? [calStart] : [])].sort()[0];
  const from = (() => {
    const p = parseDateKey(addDaysKey(oldest, -3))!;
    return zonedToInstant(p.y, p.m, p.d, 0, 0, tz);
  })();
  const [sessions, leave] = await Promise.all([
    loadSessions(token, from, new Date(now.getTime() + 86_400_000)),
    vpRpc<LeaveData>("vp_leave_overview", { p_token: token }),
  ]);
  // every pending request counts (also types that do not use credits, e.g. Holiday Off)
  const pendingDays = leave.requests.filter((r) => r.status === "pending").reduce((n, r) => n + Number(r.days), 0);
  const shownRequests = inCurrentPeriod(leave.requests, leave.period_start); // earlier periods are kept by VP Care in the history
  const leaveDates = expandLeaveDates(leave.requests, schedule.workDays);

  const leavePay = expandLeavePay(leave.requests, schedule.workDays);
  const logArgs = { schedules, fallback: schedule, sessions, now, lowerBound: "9999-12-31", leaveDates, leavePay, halfDates: expandHalfDates(leave.requests) }; // no "absent" marks for the VP's own view
  const log = buildWeekLogMulti({ ...logArgs, weekStart: viewStart });
  const thisWeekMinutes = weekTotalMinutes(viewStart === thisWeekStart ? log : buildWeekLogMulti({ ...logArgs, weekStart: thisWeekStart }));

  const base = `/vp/${token}/hours`;
  const rangeLabel = `${shortDate(viewStart)} - ${shortDate(addDaysKey(viewStart, 6))}`;
  const monthKey = today.slice(0, 7);
  const working = status.kind === "ontime" || status.kind === "late";
  const workingClient = clients.find((c) => c.id === overview.open_session?.client_id) ?? clients[0];
  const clientName = (c: (typeof clients)[number]) => c.contact_name || c.company_name;
  const nameOfClient = (id: string | null | undefined) => {
    const c = clients.find((x) => x.id === id);
    return c ? clientName(c) : "No client";
  };
  const firstName = vp.full_name.trim().split(/\s+/)[0] || "there";

  // hours of the viewed week, per client
  const weekByClient = new Map<string, number>();
  for (let i = 0; i < 7; i++) {
    for (const s of forDay(addDaysKey(viewStart, i))) {
      const m = sessionMinutes(s, now);
      if (m.invalid) continue;
      const k = s.clientId ?? "none";
      weekByClient.set(k, (weekByClient.get(k) ?? 0) + m.minutes);
    }
  }
  const scheduleByClient = new Map(schedules.map((cs) => [cs.clientId, cs]));
  const weekRows = [...new Set([...schedules.map((cs) => cs.clientId), ...weekByClient.keys()])].map((id) => {
    const cs = scheduleByClient.get(id);
    return { id, name: id === "none" ? "No client" : nameOfClient(id), minutes: weekByClient.get(id) ?? 0, label: cs ? scheduleLabel(cs.schedule, cs.weeklyHours) : "", target: cs?.schedule.flexible && cs.weeklyHours ? Number(cs.weeklyHours) : null };
  });

  // the day the VP clicked in the time log: what was worked that day, per client
  const dayParam = parseDateKey(first(sp.day)) ? first(sp.day) : "";
  const dayList = dayParam ? forDay(dayParam) : [];
  const dayByClient = new Map<string, number>();
  for (const x of dayList) {
    const m = sessionMinutes(x, now);
    if (!m.invalid) dayByClient.set(x.clientId ?? "none", (dayByClient.get(x.clientId ?? "none") ?? 0) + m.minutes);
  }
  const dayTotal = [...dayByClient.values()].reduce((n, m) => n + m, 0);
  const logoUrl = (c: (typeof clients)[number]) => (c.logo_path ? `/vp/${token}/logo/${c.id}?v=${encodeURIComponent(c.logo_path)}` : null);

  // month grid for the calendar
  const monthDays: { key: string; inMonth: boolean; log: DayLog }[] = [];
  if (calOpen) {
    for (let w = 0; w < 6; w++) {
      const weekLog = buildWeekLogMulti({ ...logArgs, weekStart: addDaysKey(calStart, w * 7) });
      for (const d of weekLog) monthDays.push({ key: d.key, inMonth: d.key.slice(0, 7) === calParam, log: d });
    }
  }
  const prevMonth = calOpen ? addDaysKey(calParam + "-01", -1).slice(0, 7) : "";
  const nextMonth = calOpen ? addDaysKey(calParam + "-28", 5).slice(0, 7) : "";
  const monthTitle = calOpen ? `${MONTHS_LONG[Number(calParam.slice(5)) - 1]} ${calParam.slice(0, 4)}` : "";
  const dayEntries = selected ? forDay(selected) : [];

  const card = "rounded-2xl bg-white shadow-md ring-1 ring-slate-100";
  const progress = leave.total > 0 ? Math.min(100, (leave.used / leave.total) * 100) : 0;
  const minDate = addDaysKey(today, -31);

  return (
    <div>
      <header className="flex items-center border-b bg-white px-4 py-4">
        <Link href={`/vp/${token}`} aria-label="Back" className="rounded-full p-2 text-gray-600 transition hover:bg-slate-100">
          <ArrowLeftIcon className="h-5 w-5" />
        </Link>
        <Image src="/hirevp-logo.png" alt="HireVP" width={520} height={127} priority className="mx-auto h-7 w-auto" />
        <span className="w-9" />
      </header>

      <main className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-6 p-4 sm:p-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
        {first(sp.files) === "failed" && (
          <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 lg:col-span-2">
            Your request was sent, but some files could not be uploaded. Tell VP Care if they are important.
          </p>
        )}

        {/* ---------------- left: client, hours, status ---------------- */}
        <div className="space-y-4">
          <section className="rounded-2xl bg-brand-gradient px-6 py-5 text-white shadow-md">
            <h1 className="text-2xl font-semibold">Hello, {firstName}! 👋</h1>
            <p className="mt-1 text-sm text-blue-100">{working ? "You're clocked in. Have a great shift!" : "Here are your hours and time off."}</p>
          </section>
          <section className={card}>
            {clients.length === 0 ? (
              <p className="p-6 text-sm text-gray-500">No client assigned yet.</p>
            ) : (
              clients.map((c, i) => (
                <div key={c.id} className={i > 0 ? "border-t border-slate-100" : ""}>
                  <div className="flex items-center gap-4 p-6">
                    <Avatar name={clientName(c)} photoUrl={logoUrl(c)} size="lg" />
                    <div>
                      <h2 className="text-2xl font-semibold leading-tight">{clientName(c)}</h2>
                      <span className="mt-1 inline-block rounded-full border px-2 py-0.5 text-xs font-medium">Client</span>
                    </div>
                  </div>
                  <div className="space-y-3 border-t border-slate-100 px-6 py-4 text-sm text-gray-700">
                    {c.contact_email && (
                      <div className="flex items-center gap-3"><MailIcon className="h-4 w-4 shrink-0 text-gray-400" /><span className="truncate">{c.contact_email}</span></div>
                    )}
                    {c.contact_phone && (
                      <div className="flex items-center gap-3"><PhoneIcon className="h-4 w-4 shrink-0 text-gray-400" />{c.contact_phone}</div>
                    )}
                  </div>
                </div>
              ))
            )}
            <div className="grid grid-cols-2 divide-x divide-slate-100 border-t border-slate-100 py-5 text-center">
              <div>
                <div className="text-2xl font-semibold tabular-nums">{formatMinutesHHMM(Math.round(status.hoursToday * 60))}</div>
                <div className="text-sm text-gray-500">Today</div>
              </div>
              <div>
                <div className="text-2xl font-semibold tabular-nums">{formatMinutesHHMM(thisWeekMinutes)}</div>
                <div className="text-sm text-gray-500">This Week</div>
              </div>
            </div>
          </section>

          {working ? (
            <div className={`flex flex-col items-center rounded-2xl px-4 py-5 text-center text-white shadow-sm ${overview.open_break ? "bg-amber-500" : "bg-green-600"}`}>
              <span className="flex items-center gap-2 text-lg font-semibold"><span className="h-2.5 w-2.5 rounded-full bg-white" />{overview.open_break ? "BREAK" : "Working"}</span>
              {workingClient && <span className="text-sm opacity-90">on {clientName(workingClient)}</span>}
            </div>
          ) : (
            <div className="flex flex-col items-center rounded-2xl bg-gray-200 px-4 py-5 text-center text-gray-600">
              <span className="text-lg font-semibold">Not clocked in</span>
            </div>
          )}
        </div>

        {/* ---------------- right: time log + time off ---------------- */}
        <div className="space-y-6">
          <section className={card}>
            <div className="flex items-center justify-between p-5">
              <h2 className="text-xl font-semibold">Time log</h2>
              <div className="flex items-center gap-2 text-sm">
                <Link href={`${base}?cal=${monthKey}`} aria-label="Open the calendar" className="rounded-lg p-1.5 text-gray-600 transition hover:bg-blue-50 hover:text-blue-700">
                  <CalendarIcon className="h-5 w-5" />
                </Link>
                {viewStart !== thisWeekStart && <Link href={base} className="rounded-lg px-3 py-1 text-blue-700 transition hover:bg-blue-50">This week</Link>}
                <Link href={`${base}?week=${addDaysKey(viewStart, -7)}`} aria-label="Previous week" className="rounded-lg p-1.5 text-gray-600 transition hover:bg-blue-50"><ChevronLeftIcon className="h-4 w-4" /></Link>
                <span className="min-w-28 text-center font-medium">{rangeLabel}</span>
                <Link href={`${base}?week=${addDaysKey(viewStart, 7)}`} aria-label="Next week" className="rounded-lg p-1.5 text-gray-600 transition hover:bg-blue-50"><ChevronRightIcon className="h-4 w-4" /></Link>
              </div>
            </div>
            <TimeLogLegend full={false} />
            <div className="grid grid-cols-7 bg-slate-50 text-center text-sm">
              {log.map((d) => (
                <div key={d.key} className="py-3">
                  <div className="font-semibold text-gray-800">{DAY_NAMES[d.dow]}</div>
                  <div className={d.isToday ? "mx-auto mt-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white" : "mt-0.5 text-xs text-gray-500"}>{d.day}</div>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 text-center">
              {log.map((d) => (
                <Link
                  key={d.key}
                  href={dayParam === d.key ? (viewStart === thisWeekStart ? base : `${base}?week=${viewStart}`) : `${base}?week=${viewStart}&day=${d.key}`}
                  scroll={false}
                  aria-label={`Hours report for ${dateLabel(d.key)}`}
                  aria-current={dayParam === d.key ? "true" : undefined}
                  className={`flex items-center justify-center rounded-lg px-0.5 py-5 transition hover:bg-blue-50 ${dayParam === d.key ? "bg-blue-50 ring-2 ring-inset ring-blue-400" : ""}`}
                >
                  <DayPill day={d} />
                </Link>
              ))}
            </div>
            {dayParam && (
              <div className="border-t border-slate-100 px-5 py-4" data-testid="day-report">
                <div className="mb-2 flex items-center justify-between text-sm">
                  <span className="font-semibold">Report for {dateLabel(dayParam)}</span>
                  <Link href={viewStart === thisWeekStart ? base : `${base}?week=${viewStart}`} scroll={false} className="text-gray-500 hover:text-gray-700">Close</Link>
                </div>
                {leaveDates.has(dayParam) && dayList.length === 0 && <p className="text-sm font-medium text-emerald-800">Approved time off ({leavePay.get(dayParam) ?? "PTO"})</p>}
                {!leaveDates.has(dayParam) && dayList.length === 0 && <p className="text-sm text-gray-500">No hours logged on this day.</p>}
                {dayList.length > 0 && (
                  <>
                    <ul className="divide-y divide-slate-100 text-sm">
                      {[...dayByClient.entries()].map(([id, m]) => (
                        <li key={id} className="flex items-center justify-between py-2"><span className="min-w-0 truncate">{id === "none" ? "No client" : nameOfClient(id)}</span><span className="font-semibold tabular-nums">{formatMinutesHHMM(m)} hrs</span></li>
                      ))}
                      {dayByClient.size > 1 && <li className="flex items-center justify-between py-2 text-gray-600"><span>Total</span><span className="font-semibold tabular-nums">{formatMinutesHHMM(dayTotal)} hrs</span></li>}
                    </ul>
                    <ul className="mt-3 space-y-2">
                      {dayList.map((x) => {
                        const m = sessionMinutes(x, now);
                        return (
                          <li key={x.clockIn.toISOString()} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm">
                            <span>{clockLabel(x.clockIn, tz)} → {x.clockOut ? clockLabel(x.clockOut, tz) : m.invalid ? "no clock-out" : "now"} <span className="text-xs font-medium text-blue-700">· {nameOfClient(x.clientId)}</span></span>
                            <span className="text-xs text-gray-500">{m.invalid ? "No clock-out" : `${formatMinutesHHMM(m.minutes)} hrs`}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
              </div>
            )}
            <div className="border-t border-slate-100 px-5 py-4">
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="font-semibold">{viewStart === thisWeekStart ? "This week" : "Week"} · hours by client</span>
                <span className="text-gray-500">{rangeLabel}</span>
              </div>
              {weekRows.length === 0 ? (
                <p className="text-sm text-gray-500">No hours logged this week.</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-sm">
                  {weekRows.map((r) => (
                    <li key={r.id} className="py-2">
                      <div className="flex items-center justify-between">
                        <span className="min-w-0 truncate">{r.name}{r.label && <span className="ml-2 text-xs text-gray-400">{r.label}</span>}</span>
                        <span className="font-semibold tabular-nums">{formatMinutesHHMM(r.minutes)} hrs</span>
                      </div>
                      {r.target && (
                        <div className="mt-1.5 flex items-center gap-2 text-xs text-gray-500">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600" style={{ width: `${Math.min(100, (r.minutes / (r.target * 60)) * 100)}%` }} /></div>
                          <span className="tabular-nums">{formatMinutesHHMM(r.minutes)} / {r.target} hrs</span>
                        </div>
                      )}
                    </li>
                  ))}
                  {weekRows.length > 1 && (
                    <li className="flex items-center justify-between py-2 text-gray-600"><span>Total</span><span className="font-semibold tabular-nums">{formatMinutesHHMM(weekRows.reduce((n, r) => n + r.minutes, 0))} hrs</span></li>
                  )}
                </ul>
              )}
            </div>
          </section>

          <section className={card}>
            <div className="flex items-center justify-between p-5">
              <h2 className="flex items-center gap-2 text-xl font-semibold">Time off <InfoIcon className="h-4 w-4 text-gray-400" /></h2>
              {leave.enabled ? (
                <Link href={`${base}?request=1`} className="rounded-lg border-2 border-blue-600 px-4 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-50">Request time off</Link>
              ) : (
                <span className="rounded-lg bg-gray-200 px-4 py-2 text-sm font-medium text-gray-700">Time off is turned off</span>
              )}
            </div>
            {!leave.enabled && <p className="border-t border-slate-100 px-5 py-3 text-sm text-gray-700">Requesting time off is turned off for your account. Please contact VP Care.</p>}
            <div className="border-t border-slate-100 p-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ["Total", leave.total, "Your time-off credits, set by VP Care"],
                  ["Used", leave.used, "Approved days that use your credits (Vacation, Sick, Emergency)"],
                  ["Remaining", leave.remaining, "Total minus used"],
                  ["Pending", pendingDays, "Days waiting for a decision"],
                ].map(([label, value, hint]) => (
                  <div key={String(label)} title={String(hint)} className="rounded-xl bg-slate-50 py-4 text-center">
                    <div className="text-2xl font-semibold">{value}</div>
                    <div className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</div>
                  </div>
                ))}
              </div>
              <div className="mt-5 text-center text-sm text-gray-600">{leave.used}/{leave.total} days</div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600" style={{ width: `${progress}%` }} /></div>
            </div>

            {shownRequests.length > 0 && (
              <div className="overflow-x-auto border-t border-slate-100">
                <table className="w-full min-w-[34rem] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-gray-600">
                    <tr><th className="px-5 py-3">Date range</th><th className="px-3 py-3">Type</th><th className="px-3 py-3">Days</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Requested</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {shownRequests.map((r) => (
                      <tr key={r.id} className="group align-top">
                        <td className="px-5 py-4">
                          <div className="font-medium">{r.start_date === r.end_date ? dateLabel(r.start_date) : `${dateLabel(r.start_date)} - ${dateLabel(r.end_date)}`}</div>
                          {r.note && <div className="mt-1 max-w-56 text-xs text-gray-500">{r.note}</div>}
                          {(r.status === "approved" || r.status === "denied") && (r.decided_by_name || r.decision_note) && (
                            <div className="mt-1 max-w-56 text-xs text-gray-500">
                              {r.status === "approved" ? "Approved" : "Denied"} by {r.decided_by_name ?? "VP Care"}{r.decision_note ? `: ${r.decision_note}` : ""}
                            </div>
                          )}
                          {r.attachments.length > 0 && <div className="mt-1 text-xs text-gray-400">{r.attachments.length} file{r.attachments.length > 1 ? "s" : ""} attached</div>}
                        </td>
                        <td className="px-3 py-4">
                          <span className="inline-block whitespace-nowrap rounded-full border px-2.5 py-1 text-xs">{r.type_name}</span>
                          {r.status === "approved" && r.pay_label && <span title={r.pay_label === "UTO" ? "Unpaid time off" : "Paid time off"} className={`ml-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold ${r.pay_label === "UTO" ? "bg-orange-100 text-orange-800" : "bg-emerald-100 text-emerald-800"}`}>{r.pay_label}</span>}
                        </td>
                        <td className="px-3 py-4">{r.days}</td>
                        <td className="px-3 py-4">
                          <span className={`inline-block rounded-full px-3 py-1 text-xs font-semibold capitalize ${STATUS_STYLE[r.status] ?? ""}`}>{r.status}</span>
                          {r.status === "pending" && <div className="mt-2"><CancelLeaveButton token={token} requestId={r.id} /></div>}
                          {r.status === "approved" && <div className="mt-2"><RequestDeleteButton token={token} requestId={r.id} requested={Boolean(r.delete_requested_at)} /></div>}
                        </td>
                        <td className="px-3 py-4 text-gray-600">{dateLabel(localDateKey(new Date(r.created_at), tz))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </main>

      {/* ---------------- time log calendar ---------------- */}
      <UrlDialog open={calOpen} closeHref={base} title="Time Log Calendar" maxWidth="max-w-5xl">
        {calOpen && (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
            <div>
              <div className="mb-3 flex items-center justify-between">
                <Link href={`${base}?cal=${prevMonth}`} aria-label="Previous month" className="rounded-lg p-1.5 hover:bg-slate-100"><ChevronLeftIcon className="h-5 w-5" /></Link>
                <span className="font-semibold">{monthTitle}</span>
                <Link href={`${base}?cal=${nextMonth}`} aria-label="Next month" className="rounded-lg p-1.5 hover:bg-slate-100"><ChevronRightIcon className="h-5 w-5" /></Link>
              </div>
              <div className="grid grid-cols-7 overflow-hidden rounded-xl border text-sm">
                {DAY_NAMES.map((n) => <div key={n} className="border-b bg-slate-50 py-2 text-center font-semibold">{n}</div>)}
                {monthDays.map(({ key, inMonth, log: d }) => (
                  <Link
                    key={key}
                    href={`${base}?cal=${calParam}&date=${key}`}
                    aria-label={`${dateLabel(key)}`}
                    className={`min-h-20 border-b border-r p-1.5 transition hover:bg-blue-50 ${selected === key ? "bg-blue-50 ring-2 ring-inset ring-blue-400" : ""}`}
                  >
                    <div className={`text-xs ${inMonth ? "font-medium text-gray-700" : "text-gray-400"}`}>{Number(key.slice(8))}</div>
                    {inMonth && <div className="mt-1"><DayPill day={d} /></div>}
                    {inMonth && [...new Set(forDay(key).map((x) => nameOfClient(x.clientId)))].slice(0, 2).map((n) => (
                      <div key={n} className="mt-0.5 truncate text-center text-[10px] leading-tight text-gray-500">{n}</div>
                    ))}
                  </Link>
                ))}
              </div>
            </div>
            <aside className="space-y-4 text-sm">
              <div>
                <div className="mb-2 font-semibold">Virtual Professionals</div>
                <div className="flex items-center gap-2"><Avatar name={vp.full_name} photoUrl={vp.photo_path ? `/vp/${token}/photo?v=${encodeURIComponent(vp.photo_path)}` : null} size="sm" />{vp.full_name}</div>
              </div>
              <div>
                <div className="mb-2 flex items-center gap-2 font-semibold"><ClockIcon className="h-4 w-4" />{selected ? dateLabel(selected) : "Pick a day"}</div>
                {selected && leaveDates.has(selected) && dayEntries.length === 0 && <p className="font-medium text-emerald-800">Approved time off ({leavePay.get(selected) ?? "PTO"})</p>}
                {selected && dayEntries.length === 0 && !leaveDates.has(selected) && <p className="text-gray-500">No time entries for this date</p>}
                {dayEntries.length > 1 && (
                  <p className="mb-2 text-xs text-gray-500">
                    {[...dayEntries.reduce((mp, x) => mp.set(nameOfClient(x.clientId), (mp.get(nameOfClient(x.clientId)) ?? 0) + (sessionMinutes(x, now).invalid ? 0 : sessionMinutes(x, now).minutes)), new Map<string, number>())].map(([n, m]) => `${n}: ${formatMinutesHHMM(m)} hrs`).join(" · ")}
                  </p>
                )}
                <ul className="space-y-2">
                  {dayEntries.map((s) => {
                    const m = sessionMinutes(s, now);
                    return (
                      <li key={s.clockIn.toISOString()} className="rounded-xl bg-slate-50 px-3 py-2">
                        <div>{clockLabel(s.clockIn, tz)} → {s.clockOut ? clockLabel(s.clockOut, tz) : m.invalid ? "no clock-out" : "now"}</div>
                        <div className="text-xs font-medium text-blue-700">{nameOfClient(s.clientId)}</div>
                        <div className="text-xs text-gray-500">{m.invalid ? "No clock-out recorded" : `${formatMinutesHHMM(m.minutes)} hrs`}</div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </aside>
          </div>
        )}
      </UrlDialog>

      {/* ---------------- request time off ---------------- */}
      <UrlDialog open={requestOpen} closeHref={base} title="Request time off">
        {requestOpen && <RequestLeaveForm token={token} types={leave.types} minDate={minDate} />}
      </UrlDialog>
    </div>
  );
}
