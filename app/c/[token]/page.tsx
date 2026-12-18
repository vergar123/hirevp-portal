import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Avatar } from "@/app/_components/avatar";
import { loadClientHome, type ClientVpState } from "@/lib/client-api";
import { HoursToday, LiveClock } from "../../vp/[token]/clock-widgets";
import { ClientBell, LocalTime } from "./widgets";

// What the client reads under a VP's name. Wording is kind: a VP who is simply not in yet is not "late" here.
function statusLine(s: ClientVpState): ReactNode {
  if (s.working) {
    if (s.vp.on_break) return "BREAK";
    return s.vp.open_session ? <>Working since <LocalTime iso={s.vp.open_session.clock_in_at} /></> : "Working";
  }
  switch (s.status.kind) {
    case "leave":
      return "On time off today";
    case "done":
      return "Clocked out";
    case "soon":
      return "Starts later today";
    case "unscheduled":
      return "No schedule set";
    case "flexible":
      return "Flexible schedule";
    default:
      return "Not clocked in";
  }
}

export default async function ClientHomePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const home = await loadClientHome(token);
  if (!home) notFound();
  const { overview, vps, notifications, now } = home;
  const { client } = overview;
  const title = client.contact_name || client.company_name;
  const logoUrl = client.logo_path ? `/c/${token}/logo?v=${encodeURIComponent(client.logo_path)}` : null;

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="relative flex min-h-56 items-center justify-center bg-brand-gradient p-8 lg:sticky lg:top-0 lg:h-screen lg:self-start">
        <Image src="/hirevp-logo-white.png" alt="HireVP" width={520} height={127} priority className="absolute left-6 top-6 h-8 w-auto" />
        <LiveClock nowMs={now.getTime()} />
      </section>

      <section className="flex flex-col items-center px-6 py-10">
        {logoUrl ? (
          <div className="rounded-2xl bg-white p-3 shadow-lg ring-1 ring-slate-200">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logoUrl} alt={client.company_name} className="h-28 w-48 object-contain" />
          </div>
        ) : (
          <Avatar name={client.company_name} size="xl" />
        )}

        <div className="mt-5 flex items-center gap-2">
          <h1 className="text-center text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
          <ClientBell token={token} unread={overview.unread} items={notifications.map((n) => ({ id: n.id, title: n.title, body: n.body, iso: n.created_at, read: n.read }))} />
        </div>
        {client.contact_name && <p className="mt-1 text-sm text-gray-500">{client.company_name}</p>}

        <div className="mt-6 w-full max-w-md space-y-4">
          {vps.length === 0 && <p className="rounded-2xl bg-white p-6 text-center text-sm text-gray-500 shadow-sm ring-1 ring-slate-100">No virtual professionals are assigned yet.</p>}
          {vps.map((s) => {
            const open = s.vp.open_session;
            return (
              <article key={s.vp.id} className={`group relative rounded-2xl p-5 shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:shadow-lg ${s.working ? (s.vp.on_break ? "bg-amber-500 text-white hover:bg-amber-600" : "bg-green-500 text-white hover:bg-green-600") : "bg-white text-gray-800 ring-1 ring-slate-200 hover:bg-blue-50 hover:ring-blue-200"}`}>
                <div className="flex items-start gap-4">
                  <Avatar name={s.vp.full_name} photoUrl={s.vp.photo_path ? `/c/${token}/photo/${s.vp.id}?v=${encodeURIComponent(s.vp.photo_path)}` : null} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h2 className="truncate text-base font-semibold">{s.vp.full_name}</h2>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.vp.employment_type === "part_time" ? "bg-slate-200 text-gray-800" : "bg-sky-100 text-sky-800"}`}>{s.vp.employment_type === "part_time" ? "Part-time" : "Full-time"}</span>
                      {s.pendingRequests > 0 && (
                        <span title="Pending time off requests" className="flex h-5 min-w-5 items-center justify-center rounded-full bg-orange-500 px-1.5 text-xs font-semibold text-white">{s.pendingRequests}</span>
                      )}
                    </div>
                    <div className={`text-sm font-medium ${s.working ? "text-white" : "text-gray-500"}`}>{statusLine(s)}</div>
                    {s.pendingRequests > 0 && <div className={`mt-0.5 text-xs ${s.working ? "text-white/90" : "text-orange-700"}`}>{s.pendingRequests} pending request{s.pendingRequests > 1 ? "s" : ""}</div>}
                  </div>
                  <div className="text-right">
                    <div className="text-xl font-bold tabular-nums">
                      <HoursToday minutes={Math.round(s.status.hoursToday * 60)} openSinceMs={s.working && open ? new Date(open.clock_in_at).getTime() : null} nowMs={now.getTime()} />
                    </div>
                    <div className={`text-xs uppercase tracking-wide ${s.working ? "text-white/90" : "text-gray-400"}`}>Today</div>
                  </div>
                </div>
                <div className="mt-4 flex justify-end">
                  <Link
                    href={`/c/${token}/vp/${s.vp.id}`}
                    // the link is stretched over the whole card (after:inset-0), so clicking anywhere on the card opens the VP
                    className={`rounded-lg px-3 py-2 text-xs font-medium transition after:absolute after:inset-0 after:rounded-2xl after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-blue-500 ${s.working ? "bg-white/25 text-white group-hover:bg-white/35" : "bg-blue-50 text-blue-700 group-hover:bg-blue-100"}`}
                  >
                    View VP&apos;s hours and time off
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </main>
  );
}
