import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/app/_components/avatar";
import { appOrigin } from "@/lib/app-url";
import { DAY_NAMES, first, shortDate } from "@/lib/date-labels";
import { loadClientProfile, loadVpOptions } from "@/lib/data";
import { formatMinutesHHMM } from "@/lib/duration";
import { addDaysKey, buildWeekLog, expandHalfDates, expandLeavePay, type DayLog } from "@/lib/schedule";
import { ArchiveDialog } from "@/app/admin/archive-dialog";
import { decryptToken } from "@/lib/token";
import { isUuid } from "@/lib/validation";
import { ArrowLeftIcon, BriefcaseIcon, ChevronLeftIcon, ChevronRightIcon, ClockIcon, DownloadIcon, MailIcon, PhoneIcon } from "../../icons";
import { LoadError } from "../../load-error";
import { LeaveTable, type LeaveRowView } from "../../time-off/leave-table";
import { ClientLinkControls } from "../client-link-controls";
import { ClientModal } from "../client-modal";

/* The pill colors follow the VP profile: blue = fine, orange = undertime, red = nothing logged / no clock-out */
type DayState = "ok" | "undertime" | "nohours" | "noclockout";
function dayState(day: DayLog, fullDayMinutes: number): DayState {
  if (day.noClockOut) return "noclockout";
  if (day.minutes === null || day.live) return "ok";
  if (!(day.minutes > 0)) return "nohours";
  return day.minutes < fullDayMinutes ? "undertime" : "ok";
}
const PILL_COLOR: Record<DayState, string> = { ok: "bg-blue-600", undertime: "bg-orange-500", nohours: "bg-red-600", noclockout: "bg-red-600" };

export default async function ClientProfilePage({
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
  let vpOptions: { id: string; full_name: string }[] = [];
  const editOpen = first(sp.edit) === "1";
  try {
    profile = await loadClientProfile(id, now, first(sp.week));
    if (profile && editOpen) vpOptions = await loadVpOptions();
  } catch (error) {
    return <LoadError error={error} />;
  }
  if (!profile) notFound();

  const { client, vps, link, viewStart, thisWeekStart } = profile;
  const base = `/admin/clients/${id}`;
  const token = link?.encrypted ? decryptToken(link.encrypted) : null;
  const linkUrl = token ? `${await appOrigin()}/c/${token}` : null;

  const working = vps.filter((v) => v.live.kind === "ontime" || v.live.kind === "late");
  const hoursToday = vps.reduce((sum, v) => sum + Math.round(v.live.hoursToday * 60), 0);

  // one row per VP, seven days each (the days are each VP's own local days)
  const rows = vps.map((v) => {
    const log = buildWeekLog({ schedule: v.vp.schedule, sessions: v.sessions, now, weekStart: viewStart, lowerBound: v.hiredOn, leaveDates: v.leaveDates, leavePay: expandLeavePay(v.leave.requests, v.vp.schedule.workDays), halfDates: expandHalfDates(v.leave.requests) });
    return { v, log };
  });
  const weekLabel = `${shortDate(viewStart)} - ${shortDate(addDaysKey(viewStart, 6))}`;
  const header = buildWeekLog({ schedule: { timezone: "UTC", workDays: [1, 2, 3, 4, 5, 6, 7], shiftStart: null, shiftEnd: null }, sessions: [], now, weekStart: viewStart, lowerBound: "9999-12-31" });

  const pendingRows: LeaveRowView[] = vps.flatMap((v) =>
    v.leave.requests
      .filter((r) => r.status === "pending")
      .map((r) => ({
        id: r.id, vpId: v.vp.id, vpName: v.vp.full_name, vpPhoto: v.vp.photoPath, type_name: r.type_name, start_date: r.start_date, end_date: r.end_date,
        days: r.days, status: r.status, note: r.note, decision_note: r.decision_note, decided_by_name: r.decided_by_name, created_at: r.created_at, pay_kind: r.pay_kind, pay_by_client: r.pay_by_client, uses_credits: r.uses_credits, delete_requested_at: r.delete_requested_at, delete_request_note: r.delete_request_note, attachments: r.attachments,
      }))
  );

  const card = "rounded-2xl bg-white shadow-md ring-1 ring-slate-100";
  const title = client.company_name;

  return (
    <div className="space-y-4">
      <Link href="/admin/clients" className="inline-flex items-center gap-2 text-sm text-gray-600 transition hover:text-blue-700">
        <ArrowLeftIcon className="h-4 w-4" /> Clients
      </Link>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
        {/* ---------------- left: the client ---------------- */}
        <div>
          <section className={card}>
            <div className="flex items-center gap-4 p-6">
              <Avatar name={title} photoUrl={client.logoPath ? `/admin/files/${client.logoPath}` : null} size="lg" />
              <div className="min-w-0">
                <h1 className="text-2xl font-semibold leading-tight">{title}</h1>
                {client.status !== "active" && <span className="mt-1 inline-block rounded bg-gray-200 px-2 py-0.5 text-xs capitalize text-gray-700">{client.status}</span>}
              </div>
            </div>

            <div className="space-y-3 border-t border-slate-100 px-6 py-4 text-sm text-gray-700">
              <div className="flex items-center gap-3"><BriefcaseIcon className="h-4 w-4 shrink-0 text-gray-400" /><span>{client.contact_name ?? "No contact name"}</span></div>
              <div className="flex items-center gap-3"><MailIcon className="h-4 w-4 shrink-0 text-gray-400" /><span className="truncate">{client.contact_email ?? "Not provided"}</span></div>
              <div className="flex items-center gap-3"><PhoneIcon className="h-4 w-4 shrink-0 text-gray-400" /><span>{client.contact_phone ?? "Not provided"}</span></div>
              <div className="flex items-center gap-3"><BriefcaseIcon className="h-4 w-4 shrink-0 text-gray-400" /><span>{vps.length} VP{vps.length === 1 ? "" : "s"} Assigned</span></div>
              <div className="flex items-center gap-3"><ClockIcon className="h-4 w-4 shrink-0 text-gray-400" /><span>{working.length} Currently Working</span></div>
            </div>

            <div className="border-t border-slate-100 px-6 py-4">
              <div className="text-sm text-gray-500">Hours Today</div>
              <div className="text-2xl font-semibold tabular-nums">{formatMinutesHHMM(hoursToday)}</div>
            </div>

            <div className="space-y-3 border-t border-slate-100 px-6 py-4">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-600">Virtual professionals</h2>
              {vps.length === 0 ? (
                <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-gray-500">No VPs assigned yet</p>
              ) : (
                vps.map((v) => {
                  const isWorking = v.live.kind === "ontime" || v.live.kind === "late";
                  const onBreak = isWorking && Boolean(v.live.onBreak);
                  return (
                    <Link
                      key={v.vp.id}
                      href={`/admin/vps/${v.vp.id}`}
                      className={`flex items-center gap-3 rounded-xl px-4 py-3 transition hover:brightness-95 ${onBreak ? "bg-amber-500 text-white" : isWorking ? "bg-green-500 text-white" : "bg-slate-50 hover:bg-blue-50"}`}
                    >
                      <Avatar name={v.vp.full_name} photoUrl={v.vp.photoPath ? `/admin/files/${v.vp.photoPath}` : null} size="sm" />
                      <div className="min-w-0">
                        <div className="truncate font-semibold">{v.vp.full_name}</div>
                        {isWorking && <div className="flex items-center gap-1.5 text-xs"><span className="h-2 w-2 rounded-full bg-white" />{onBreak ? "BREAK" : "Working on this client"}</div>}
                      </div>
                    </Link>
                  );
                })
              )}
            </div>

            <div className="space-y-3 border-t border-slate-100 p-6">
              <div className="flex gap-2">
                <Link href={`${base}?edit=1`} className="inline-flex items-center rounded-lg border border-blue-600 bg-white px-4 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-50">Edit</Link>
                <div className="min-w-0 flex-1"><ClientLinkControls clientId={id} url={linkUrl} /></div>
              </div>
              {link && !linkUrl && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">This link exists but its saved copy can&apos;t be read (it was created before encryption was set up, or the key changed). Use &quot;Replace link&quot; to make a new one.</p>
              )}
              <ArchiveDialog
                kind="client"
                id={id}
                archived
                buttonLabel="Archive this client"
                buttonClassName="cursor-pointer rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 transition hover:bg-red-50"
                title={`Archive ${title}?`}
                message="The client disappears from the lists, searches, VP pages and exports, and their dashboard link stops working. Nothing is deleted: restore them any time from Archives."
                afterHref="/admin/clients"
              />
              {link && <p className="text-xs text-gray-500">{link.lastUsedAt ? `Last opened ${shortDate(link.lastUsedAt.slice(0, 10))}` : "Not opened yet"}</p>}
            </div>
          </section>
        </div>

        {/* ---------------- right: requests, time log, time off ---------------- */}
        <div className="space-y-6">
          {pendingRows.length > 0 && (
            <section aria-label="Pending time off requests" className="overflow-hidden rounded-2xl border border-orange-200 bg-orange-50">
              <h2 className="px-5 pt-5 font-semibold text-orange-800">{pendingRows.length} pending time off request{pendingRows.length > 1 ? "s" : ""}</h2>
              <p className="px-5 text-xs text-orange-700">The client can decide these from their own dashboard. You can also decide them here.</p>
              <div className="mt-3 bg-white"><LeaveTable rows={pendingRows} showVp /></div>
            </section>
          )}

          <section className={card}>
            <div className="flex flex-wrap items-center justify-between gap-3 p-5">
              <h2 className="text-xl font-semibold">Schedule</h2>
              <Link href={`/admin/export?client=${id}`} className="inline-flex items-center gap-2 rounded-lg border-2 border-blue-600 px-4 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-50">
                <DownloadIcon className="h-4 w-4" /> Export Client Data
              </Link>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3">
              <h3 className="font-semibold">Time log</h3>
              <div className="flex items-center gap-2 text-sm">
                {viewStart !== thisWeekStart && <Link href={base} className="rounded-lg px-3 py-1 text-blue-700 transition hover:bg-blue-50">This week</Link>}
                <Link href={`${base}?week=${addDaysKey(viewStart, -7)}`} aria-label="Previous week" className="rounded-lg p-1.5 text-gray-600 transition hover:bg-blue-50"><ChevronLeftIcon className="h-4 w-4" /></Link>
                <span className="min-w-28 text-center font-medium">{weekLabel}</span>
                <Link href={`${base}?week=${addDaysKey(viewStart, 7)}`} aria-label="Next week" className="rounded-lg p-1.5 text-gray-600 transition hover:bg-blue-50"><ChevronRightIcon className="h-4 w-4" /></Link>
              </div>
            </div>
            {rows.length === 0 ? (
              <p className="border-t border-slate-100 px-5 py-6 text-sm text-gray-500">No VPs to show yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[44rem] text-center text-sm">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="w-48 px-5 py-3" />
                      {header.map((d) => (
                        <th key={d.key} className="py-3 font-normal">
                          <div className="font-semibold text-gray-800">{DAY_NAMES[d.dow]}</div>
                          <div className="text-xs text-gray-500">{d.day}</div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map(({ v, log }) => (
                      <tr key={v.vp.id}>
                        <td className="px-5 py-4 text-left">
                          <Link href={`/admin/vps/${v.vp.id}`} className="flex items-center gap-2 font-medium hover:text-blue-700">
                            <Avatar name={v.vp.full_name} photoUrl={v.vp.photoPath ? `/admin/files/${v.vp.photoPath}` : null} size="sm" />
                            <span className="truncate">{v.vp.full_name}</span>
                          </Link>
                        </td>
                        {log.map((day) => {
                          const state = dayState(day, v.live.shiftMinutes);
                          return (
                            <td key={day.key} className="px-0.5 py-4">
                              <div className="flex flex-col items-center gap-1">
                                {day.minutes === null ? (
                                  day.leavePay ? null : <span className="text-gray-400">-</span>
                                ) : (
                                  <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums text-white ${PILL_COLOR[state]}`}>
                                    {day.live ? <span className="h-2 w-2 animate-pulse rounded-full bg-white" /> : <ClockIcon className="h-3 w-3" />}
                                    {formatMinutesHHMM(day.minutes)}
                                  </span>
                                )}
                                {state === "noclockout" && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold leading-none text-red-700">No clock-out</span>}
                                {day.leavePay && (
                                  <span title={`${day.leaveHalf ? "Half day, " : ""}${day.leavePay === "UTO" ? "unpaid time off" : "paid time off"}`} className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold leading-none ${day.leavePay === "UTO" ? "bg-orange-100 text-orange-800" : "bg-emerald-100 text-emerald-800"}`}>{day.leaveHalf ? `½ ${day.leavePay}` : day.leavePay}</span>
                                )}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={card}>
            <h2 className="p-5 text-xl font-semibold">Time off</h2>
            {vps.length === 0 ? (
              <p className="border-t border-slate-100 px-5 py-6 text-sm text-gray-500">No VPs to show yet.</p>
            ) : (
              <div className="overflow-x-auto border-t border-slate-100">
                <table className="w-full min-w-[30rem] text-center text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-gray-600">
                    <tr><th className="px-5 py-3" /><th className="py-3">Total</th><th className="py-3">Used</th><th className="py-3">Remaining</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vps.map((v) => (
                      <tr key={v.vp.id}>
                        <td className="px-5 py-4 text-left">
                          <Link href={`/admin/vps/${v.vp.id}`} className="flex items-center gap-2 font-medium hover:text-blue-700">
                            <Avatar name={v.vp.full_name} photoUrl={v.vp.photoPath ? `/admin/files/${v.vp.photoPath}` : null} size="sm" />
                            {v.vp.full_name}
                          </Link>
                        </td>
                        <td className="py-4 font-semibold">{v.leave.total}</td>
                        <td className="py-4">
                          <span className="font-semibold text-orange-600">{v.leave.used}</span>
                          {v.leave.pending > 0 && <div className="text-xs text-orange-500">+{v.leave.pending} pending</div>}
                        </td>
                        <td className="py-4 font-semibold text-blue-600">{v.leave.remaining}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>

      <ClientModal
        key={editOpen ? "edit" : "closed"}
        open={editOpen}
        closeHref={base}
        vps={vpOptions}
        initial={
          editOpen
            ? {
                id: client.id,
                contactName: client.contact_name ?? "",
                companyName: client.company_name,
                contactEmail: client.contact_email ?? "",
                contactPhone: client.contact_phone ?? "",
                vpIds: vps.map((v) => v.vp.id),
                logoUrl: client.logoPath ? `/admin/files/${client.logoPath}` : null,
              }
            : undefined
        }
      />
    </div>
  );
}
