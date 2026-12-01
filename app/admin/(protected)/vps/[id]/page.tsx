import Link from "next/link";
import { notFound } from "next/navigation";
import { ADMIN_TIMEZONE, ADMIN_TIMEZONE_LABEL } from "@/lib/attendance-rules";
import { loadVpProfile } from "@/lib/data";
import { formatMinutesHHMM } from "@/lib/duration";
import {
  addDaysKey,
  buildWeekLog,
  parseDateKey,
  weekTotalMinutes,
  type DayLog,
  type VpStatus,
} from "@/lib/schedule";
import { isUuid } from "@/lib/validation";
import { needsAttention } from "@/lib/vp-display";
import { formatMinutes, lateMessage, overdueMessage, staleMessage, whatsappUrl } from "@/lib/whatsapp";
import {
  ArrowLeftIcon,
  BriefcaseIcon,
  ChatIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  MailIcon,
  PhoneIcon,
} from "../../icons";
import { LoadError } from "../../load-error";
import { Avatar } from "@/app/_components/avatar";
import { UrlDialog } from "@/app/_components/url-dialog";
import { appOrigin } from "@/lib/app-url";
import { loadClients } from "@/lib/data";
import { decryptToken } from "@/lib/token";
import { getTimeZones } from "@/lib/validation";
import { AllowanceForm } from "../../time-off/allowance-form";
import { LeaveTable, type LeaveRowView } from "../../time-off/leave-table";
import { LinkControls } from "../link-controls";
import { VpModal } from "../vp-modal";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/* ==========================================================================
   TIME LOG RULES: the wording and colors live here
   (the minutes rules, like the 12-hour limit, live in lib/attendance-rules.ts)
   ========================================================================== */

type DayState = "ok" | "undertime" | "nohours" | "noclockout";

// Undertime = a finished day with fewer minutes than the VP's own scheduled shift (8:00 for a standard shift)
function dayState(day: DayLog, fullDayMinutes: number): DayState {
  if (day.noClockOut) return "noclockout";
  if (day.minutes === null || day.live) return "ok"; // a shift still in progress isn't judged yet
  if (!(day.minutes > 0)) return "nohours"; // 00:00 = nothing logged
  return day.minutes < fullDayMinutes ? "undertime" : "ok";
}

// 8 -> "8 mins", 1 -> "1 min", 75 -> "1h 15m"
function lateLabel(minutes: number): string {
  if (minutes >= 60) return formatMinutes(minutes);
  return `${minutes} ${minutes === 1 ? "min" : "mins"}`;
}

const PILL_COLOR: Record<DayState, string> = {
  ok: "bg-blue-600",
  undertime: "bg-orange-500",
  nohours: "bg-red-600",
  noclockout: "bg-red-600",
};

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
const SOON =
  "inline-flex cursor-not-allowed items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium opacity-60";

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
}

function StatusBanner({ d, clientLabel }: { d: VpStatus; clientLabel: string | null }) {
  const base = "flex flex-col items-center justify-center rounded-2xl px-4 py-5 text-center text-white shadow-sm";
  if (d.kind === "ontime" || d.kind === "late") {
    return (
      <div className={`${base} bg-green-600`}>
        <span className="flex items-center gap-2 text-lg font-semibold">
          <span className="h-2.5 w-2.5 rounded-full bg-white" />
          Working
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
      <span className="text-lg font-semibold">{d.kind === "unscheduled" ? "No schedule set" : "Idle"}</span>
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
  try {
    profile = await loadVpProfile(id, now, first(sp.week));
  } catch (error) {
    return <LoadError error={error} />;
  }
  if (!profile) notFound();

  const { vp, sessions, live: d, lowerBound, viewStart, thisWeekStart } = profile;
  const viewingThisWeek = viewStart === thisWeekStart;

  const logArgs = { schedule: vp.schedule, sessions, now, lowerBound };
  const log = buildWeekLog({ ...logArgs, weekStart: viewStart });
  const thisWeekMinutes = weekTotalMinutes(
    viewingThisWeek ? log : buildWeekLog({ ...logArgs, weekStart: thisWeekStart })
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
  const editOpen = first(sp.edit) === "1";
  const allowanceOpen = first(sp.allowance) === "1";
  const token = profile.link?.encrypted ? decryptToken(profile.link.encrypted) : null;
  const linkUrl = token ? `${await appOrigin()}/vp/${token}` : null;
  const leaveRows: LeaveRowView[] = leave.requests.map((r) => ({ id: r.id, vpId: vp.id, type_name: r.type_name, start_date: r.start_date, end_date: r.end_date, days: r.days, status: r.status, note: r.note, decision_note: r.decision_note, decided_by_name: r.decided_by_name, created_at: r.created_at, attachments: r.attachments }));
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

      <div className="grid gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
        {/* ------------------------------ left column ------------------------------ */}
        <div className="space-y-4">
          <section className={card}>
            <div className="flex items-center gap-4 p-6">
              <Avatar name={vp.full_name} photoUrl={vp.photoPath ? `/admin/files/${vp.photoPath}` : null} size="lg" />
              <h1 className="text-2xl font-semibold leading-tight">{vp.full_name}</h1>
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
                      <div className="text-xs text-gray-500">Hired on {usDate(c.started_at)}</div>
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
                  const state = dayState(day, fullDay);
                  const short = day.minutes !== null ? fullDay - day.minutes : 0;
                  const title =
                    state === "undertime"
                      ? `Undertime: ${formatMinutesHHMM(short)} short of a full ${formatMinutesHHMM(fullDay)} day`
                      : state === "nohours"
                        ? "No hours logged"
                        : state === "noclockout"
                          ? "An entry with no clock-out recorded (over 12 hours counts as none)"
                          : undefined;
                  return (
                    <div key={day.key} className="flex flex-col items-center justify-center gap-1 px-1 py-4">
                      {day.minutes === null ? (
                        <span className="text-gray-300">-</span>
                      ) : (
                        <>
                          <span
                            title={title}
                            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold tabular-nums text-white ${PILL_COLOR[state]}`}
                          >
                            {day.live ? (
                              <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
                            ) : (
                              <ClockIcon className="h-3.5 w-3.5" />
                            )}
                            {formatMinutesHHMM(day.minutes)}
                          </span>
                          {day.live && (
                            <span className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-semibold leading-none text-green-700">
                              Working
                            </span>
                          )}
                          {state === "undertime" && (
                            <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-semibold leading-none text-orange-700">
                              Undertime
                            </span>
                          )}
                          {state === "nohours" && (
                            <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold leading-none text-red-700">
                              No hours
                            </span>
                          )}
                          {state === "noclockout" && (
                            <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold leading-none text-red-700">
                              No clock-out
                            </span>
                          )}
                          {day.lateMinutes > 0 && (
                            <span
                              title={`Clocked in ${lateLabel(day.lateMinutes)} late`}
                              className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold leading-none text-red-700"
                            >
                              Late {lateLabel(day.lateMinutes)}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="border-t border-slate-100 px-5 py-3 text-xs text-gray-500">
                Orange = under {formatMinutesHHMM(fullDay)} (undertime) · Red = no hours or no clock-out · Late =
                clocked in after the shift start · Working = still clocked in
              </p>
            </div>
          </section>

          <section className={card}>
            <div className="flex items-center justify-between p-5">
              <h2 className="text-xl font-semibold">Time off <span className="text-sm font-normal text-gray-500">{leave.year}</span></h2>
              <Link
                href={`/admin/vps/${id}?allowance=1`}
                className="inline-flex items-center justify-center rounded-lg border border-blue-600 px-4 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-50"
              >
                Adjust time off
              </Link>
            </div>
            <div className="border-t border-slate-100 p-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ["Total", leave.total],
                  ["Used", leave.used],
                  ["Remaining", leave.remaining],
                  ["Pending", leave.pending],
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
            status: vp.status,
            clientIds: vp.clients.map((c) => c.id),
            photoUrl: vp.photoPath ? `/admin/files/${vp.photoPath}` : null,
          }}
        />
      )}
      <UrlDialog open={allowanceOpen} closeHref={`/admin/vps/${id}`} title="Adjust time off">
        {allowanceOpen && <AllowanceForm vpId={id} year={leave.year} total={leave.total} closeHref={`/admin/vps/${id}`} />}
      </UrlDialog>
    </div>
  );
}
