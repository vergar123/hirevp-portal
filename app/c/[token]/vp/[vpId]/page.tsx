import Image from "next/image";
import { TimeLogLegend } from "@/app/_components/time-log-legend";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/app/_components/avatar";
import { DayCell } from "@/app/admin/(protected)/vps/[id]/day-cell";
import { UrlDialog } from "@/app/_components/url-dialog";
import {
  ArrowLeftIcon,
  BriefcaseIcon,
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  InfoIcon,
  MailIcon,
  PhoneIcon,
} from "@/app/admin/(protected)/icons";
import { loadClientHome, loadClientSessions, scheduleOfVp } from "@/lib/client-api";
import { DAY_NAMES, MONTHS_LONG, dateLabel, first, rangeLabel, shortDate } from "@/lib/date-labels";
import { formatMinutesHHMM } from "@/lib/duration";
import {
  addDaysKey,
  buildWeekLog,
  clockLabel,
  expandHalfDates,
  expandLeaveDates,
  expandLeavePay,
  localDateKey,
  parseDateKey,
  scheduledMinutes,
  sessionMinutes,
  sessionsForDay,
  weekStartKey,
  weekTotalMinutes,
  zonedToInstant,
  type DayLog,
} from "@/lib/schedule";
import { inCurrentPeriod } from "@/lib/leave-period";
import { isUuid } from "@/lib/validation";
import { DecideBox } from "../../widgets";

const STATUS_STYLE: Record<string, string> = {
  approved: "bg-green-600 text-white",
  pending: "bg-amber-100 text-amber-800",
  denied: "bg-red-100 text-red-700",
  cancelled: "bg-gray-200 text-gray-600",
};


// "2026-10-07" -> "10/7/2026"
const usDate = (isoDate: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  return m ? `${Number(m[2])}/${Number(m[3])}/${m[1]}` : isoDate;
};

export default async function ClientVpPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string; vpId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token, vpId } = await params;
  const sp = await searchParams;
  if (!isUuid(vpId)) notFound();
  const home = await loadClientHome(token);
  if (!home) notFound();
  const state = home.vps.find((s) => s.vp.id === vpId);
  if (!state) notFound(); // not one of THIS client's VPs
  const { overview, now } = home;
  const { vp, status, leave } = state;
  const { client } = overview;
  const tz = vp.timezone;
  const schedule = scheduleOfVp(vp);
  const fullDay = scheduledMinutes(schedule);
  // every pending request counts (also types that do not use credits, e.g. Holiday Off)
  const pendingDays = leave.requests.filter((r) => r.status === "pending").reduce((n, r) => n + Number(r.days), 0);
  const shownRequests = inCurrentPeriod(leave.requests, leave.period_start); // earlier periods stay with VP Care in the history
  const leaveDates = expandLeaveDates(leave.requests, schedule.workDays);

  const today = localDateKey(now, tz);
  const weekParam = first(sp.week);
  const viewStart = weekStartKey(parseDateKey(weekParam) ? weekParam : today);
  const thisWeekStart = weekStartKey(today);

  const calParam = /^\d{4}-\d{2}$/.test(first(sp.cal)) ? first(sp.cal) : "";
  const calOpen = calParam !== "" && parseDateKey(calParam + "-01") !== null;
  const calFirst = calOpen ? calParam + "-01" : today.slice(0, 7) + "-01";
  const calStart = weekStartKey(calFirst);
  const selected = parseDateKey(first(sp.date)) ? first(sp.date) : "";

  const oldest = [viewStart, thisWeekStart, ...(calOpen ? [calStart] : [])].sort()[0];
  const from = (() => {
    const p = parseDateKey(addDaysKey(oldest, -3))!;
    return zonedToInstant(p.y, p.m, p.d, 0, 0, tz);
  })();
  const sessions = (await loadClientSessions(token, from, new Date(now.getTime() + 86_400_000))).get(vp.id) ?? [];

  const leavePay = expandLeavePay(leave.requests, schedule.workDays);
  const logArgs = { schedule, sessions, now, lowerBound: "9999-12-31", leaveDates, leavePay, halfDates: expandHalfDates(leave.requests) }; // no "absent" marks in the client's view
  const log = buildWeekLog({ ...logArgs, weekStart: viewStart });
  const thisWeekMinutes = weekTotalMinutes(viewStart === thisWeekStart ? log : buildWeekLog({ ...logArgs, weekStart: thisWeekStart }));

  const base = `/c/${token}/vp/${vp.id}`;
  const weekLabel = `${shortDate(viewStart)} - ${shortDate(addDaysKey(viewStart, 6))}`;
  const monthKey = today.slice(0, 7);
  const clientTitle = client.contact_name || client.company_name;
  const logoUrl = client.logo_path ? `/c/${token}/logo?v=${encodeURIComponent(client.logo_path)}` : null;
  const photoUrl = vp.photo_path ? `/c/${token}/photo/${vp.id}?v=${encodeURIComponent(vp.photo_path)}` : null;

  const monthDays: { key: string; inMonth: boolean; log: DayLog }[] = [];
  if (calOpen) {
    for (let w = 0; w < 6; w++) {
      for (const d of buildWeekLog({ ...logArgs, weekStart: addDaysKey(calStart, w * 7) })) monthDays.push({ key: d.key, inMonth: d.key.slice(0, 7) === calParam, log: d });
    }
  }
  const prevMonth = calOpen ? addDaysKey(calParam + "-01", -1).slice(0, 7) : "";
  const nextMonth = calOpen ? addDaysKey(calParam + "-28", 5).slice(0, 7) : "";
  const monthTitle = calOpen ? `${MONTHS_LONG[Number(calParam.slice(5)) - 1]} ${calParam.slice(0, 4)}` : "";
  const dayEntries = selected ? sessionsForDay(schedule, sessions, selected) : [];

  const card = "rounded-2xl bg-white shadow-md ring-1 ring-slate-100";
  const progress = leave.total > 0 ? Math.min(100, (leave.used / leave.total) * 100) : 0;
  const pendingItems = leave.requests
    .filter((r) => r.status === "pending")
    .map((r) => ({ id: r.id, vpName: vp.full_name, range: rangeLabel(r.start_date, r.end_date), days: r.days, typeName: r.type_name, note: r.note, payByClient: r.pay_by_client }));

  return (
    <div>
      <header className="flex items-center border-b bg-white px-4 py-4">
        <Link href={`/c/${token}`} aria-label="Back" className="rounded-full p-2 text-gray-600 transition hover:bg-slate-100">
          <ArrowLeftIcon className="h-5 w-5" />
        </Link>
        <Image src="/hirevp-logo.png" alt="HireVP" width={520} height={127} priority className="mx-auto h-7 w-auto" />
        <span className="w-9" />
      </header>

      <main className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-6 p-4 sm:p-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
        {/* ---------------- left: the VP ---------------- */}
        <div className="space-y-4">
          <section className={card}>
            <div className="flex items-center gap-4 p-6">
              <Avatar name={vp.full_name} photoUrl={photoUrl} size="lg" />
              <div className="min-w-0">
                <h1 className="text-2xl font-semibold leading-tight">{vp.full_name}</h1>
                <span className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${vp.employment_type === "part_time" ? "bg-slate-200 text-gray-800" : "bg-sky-100 text-sky-800"}`}>{vp.employment_type === "part_time" ? "Part-time" : "Full-time"}</span>
              </div>
            </div>
            <div className="space-y-3 border-t border-slate-100 px-6 py-4 text-sm text-gray-700">
              <div className="flex items-center gap-3"><MailIcon className="h-4 w-4 shrink-0 text-gray-400" /><span className="truncate">{vp.email}</span></div>
              <div className="flex items-center gap-3"><PhoneIcon className="h-4 w-4 shrink-0 text-gray-400" />{vp.phone ?? "Not provided"}</div>
              <div className="flex items-center gap-3"><CalendarIcon className="h-4 w-4 shrink-0 text-gray-400" />Hired {usDate(vp.hired_on)}</div>
            </div>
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
            <div className="border-t border-slate-100 p-6">
              <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-gray-600">Working for</div>
              <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3">
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoUrl} alt="" className="h-9 w-9 rounded-lg bg-white object-contain" />
                ) : (
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-200 text-gray-500"><BriefcaseIcon className="h-4 w-4" /></span>
                )}
                <span className="truncate text-sm font-medium">{clientTitle}</span>
              </div>
            </div>
          </section>

          {state.working ? (
            <div className={`flex flex-col items-center rounded-2xl px-4 py-5 text-center text-white shadow-sm ${vp.on_break ? "bg-amber-500" : "bg-green-600"}`}>
              <span className="flex items-center gap-2 text-lg font-semibold"><span className="h-2.5 w-2.5 rounded-full bg-white" />{vp.on_break ? "BREAK" : "Working"}</span>
              <span className="text-sm opacity-90">on {clientTitle}</span>
            </div>
          ) : (
            <div className="flex flex-col items-center rounded-2xl bg-gray-200 px-4 py-5 text-center text-gray-600">
              <span className="text-lg font-semibold">{status.kind === "leave" ? "On time off today" : "Not clocked in"}</span>
            </div>
          )}
        </div>

        {/* ---------------- right: requests to decide, time log, time off ---------------- */}
        <div className="space-y-6">
          <DecideBox token={token} items={pendingItems} />

          <section className={card}>
            <div className="flex items-center justify-between p-5">
              <h2 className="text-xl font-semibold">Time log</h2>
              <div className="flex items-center gap-2 text-sm">
                <Link href={`${base}?cal=${monthKey}`} aria-label="Open the calendar" className="rounded-lg p-1.5 text-gray-600 transition hover:bg-blue-50 hover:text-blue-700"><CalendarIcon className="h-5 w-5" /></Link>
                {viewStart !== thisWeekStart && <Link href={base} className="rounded-lg px-3 py-1 text-blue-700 transition hover:bg-blue-50">This week</Link>}
                <Link href={`${base}?week=${addDaysKey(viewStart, -7)}`} aria-label="Previous week" className="rounded-lg p-1.5 text-gray-600 transition hover:bg-blue-50"><ChevronLeftIcon className="h-4 w-4" /></Link>
                <span className="min-w-28 text-center font-medium">{weekLabel}</span>
                <Link href={`${base}?week=${addDaysKey(viewStart, 7)}`} aria-label="Next week" className="rounded-lg p-1.5 text-gray-600 transition hover:bg-blue-50"><ChevronRightIcon className="h-4 w-4" /></Link>
              </div>
            </div>
            <TimeLogLegend />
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
                <div key={d.key} className="flex items-center justify-center px-0.5 py-5"><DayCell day={d} fullDay={fullDay} /></div>
              ))}
            </div>
            <p className="border-t border-slate-100 px-5 py-3 text-xs text-gray-500">
              Orange = under {formatMinutesHHMM(fullDay)} (undertime) · Red = no hours or no clock-out · Late = clocked in after the shift start · Working = still clocked in · BREAK time is not counted · PTO = paid time off · UTO = unpaid time off
            </p>
          </section>

          <section className={card}>
            <div className="p-5">
              <h2 className="flex items-center gap-2 text-xl font-semibold">Time off <InfoIcon className="h-4 w-4 text-gray-400" /></h2>
            </div>
            <div className="border-t border-slate-100 p-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ["Total", leave.total, "The VP's time-off credits, set by VP Care"],
                  ["Used", leave.used, "Approved days this year"],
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
                      <tr key={r.id} className="align-top">
                        <td className="px-5 py-4">
                          <div className="font-medium">{rangeLabel(r.start_date, r.end_date)}</div>
                          {r.note && <div className="mt-1 max-w-56 text-xs text-gray-500">{r.note}</div>}
                          {(r.status === "approved" || r.status === "denied") && (r.decided_by_name || r.decision_note) && (
                            <div className={`mt-2 max-w-56 rounded-lg px-2.5 py-1.5 text-xs ${r.status === "approved" ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
                              <div className="font-medium">Approval note:</div>
                              {r.status === "approved" ? "Approved" : "Denied"} by {r.decided_by_name ?? "VP Care"}{r.decision_note ? ` - ${r.decision_note}` : ""}
                            </div>
                          )}
                          {r.attachment_count > 0 && <div className="mt-1 text-xs text-gray-400">{r.attachment_count} file{r.attachment_count > 1 ? "s" : ""} attached</div>}
                        </td>
                        <td className="px-3 py-4"><span className="inline-block whitespace-nowrap rounded-full border px-2.5 py-1 text-xs">{r.type_name}</span>{r.status === "approved" && r.pay_label && <span title={r.pay_label === "UTO" ? "Unpaid time off" : "Paid time off"} className={`ml-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold ${r.pay_label === "UTO" ? "bg-orange-100 text-orange-800" : "bg-emerald-100 text-emerald-800"}`}>{r.pay_label}</span>}</td>
                        <td className="px-3 py-4">{r.days}</td>
                        <td className="px-3 py-4"><span className={`inline-block rounded-full px-3 py-1 text-xs font-semibold capitalize ${STATUS_STYLE[r.status] ?? ""}`}>{r.status}</span></td>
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
                    aria-label={dateLabel(key)}
                    className={`min-h-20 border-b border-r p-1.5 transition hover:bg-blue-50 ${selected === key ? "bg-blue-50 ring-2 ring-inset ring-blue-400" : ""}`}
                  >
                    <div className={`text-xs ${inMonth ? "font-medium text-gray-700" : "text-gray-400"}`}>{Number(key.slice(8))}</div>
                    {inMonth && <div className="mt-1"><DayCell day={d} fullDay={fullDay} compact /></div>}
                  </Link>
                ))}
              </div>
            </div>
            <aside className="space-y-4 text-sm">
              <div>
                <div className="mb-2 font-semibold">Virtual Professional</div>
                <div className="flex items-center gap-2"><Avatar name={vp.full_name} photoUrl={photoUrl} size="sm" />{vp.full_name}</div>
              </div>
              <div>
                <div className="mb-2 flex items-center gap-2 font-semibold"><ClockIcon className="h-4 w-4" />{selected ? dateLabel(selected) : "Pick a day"}</div>
                {selected && leaveDates.has(selected) && dayEntries.length === 0 && <p className="font-medium text-emerald-800">Approved time off ({leavePay.get(selected) ?? "PTO"})</p>}
                {selected && dayEntries.length === 0 && !leaveDates.has(selected) && <p className="text-gray-500">No time entries for this date</p>}
                <ul className="space-y-2">
                  {dayEntries.map((s) => {
                    const m = sessionMinutes(s, now);
                    return (
                      <li key={s.clockIn.toISOString()} className="rounded-xl bg-slate-50 px-3 py-2">
                        <div>{clockLabel(s.clockIn, tz)} &rarr; {s.clockOut ? clockLabel(s.clockOut, tz) : m.invalid ? "no clock-out" : "now"}</div>
                        <div className="text-xs text-gray-500">{m.invalid ? "No clock-out recorded" : `${formatMinutesHHMM(m.minutes)} hrs`}</div>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-3 text-xs text-gray-400">Times are in the VP&apos;s time zone ({tz.replace("_", " ")}).</p>
              </div>
            </aside>
          </div>
        )}
      </UrlDialog>
    </div>
  );
}
