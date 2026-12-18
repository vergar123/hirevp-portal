import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/app/_components/avatar";
import { loadVpHome } from "@/lib/vp-api";
import { clockLabel, localParts } from "@/lib/schedule";
import { BriefcaseIcon } from "../../admin/(protected)/icons";
import { Bell, ClockControls, HoursToday, LiveClock } from "./clock-widgets";

export default async function VpClockPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const home = await loadVpHome(token);
  if (!home) notFound();
  const { overview, status, notifications, now } = home;
  const { vp, clients } = overview;
  const tz = vp.timezone;

  const hour = localParts(now, tz).h;
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const open = overview.open_session;
  const openSince = open ? new Date(open.clock_in_at) : null;
  const working = status.kind === "ontime" || status.kind === "late";
  const when = (iso: string) =>
    new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz }).format(new Date(iso));

  const photoUrl = vp.photo_path ? `/vp/${token}/photo?v=${encodeURIComponent(vp.photo_path)}` : null;
  const clientName = (c: (typeof clients)[number]) => c.contact_name || c.company_name;

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="relative flex min-h-56 items-center justify-center bg-brand-gradient p-8 lg:sticky lg:top-0 lg:h-screen lg:self-start">
        <Image src="/hirevp-logo-white.png" alt="HireVP" width={520} height={127} priority className="absolute left-6 top-6 h-8 w-auto" />
        <LiveClock nowMs={now.getTime()} />
      </section>

      <section className="relative flex flex-col items-center px-6 py-10">
        <div className="flex items-center gap-2">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            {greeting}, {vp.full_name.split(" ")[0]}
          </h1>
          <Bell
            token={token}
            unread={overview.unread}
            items={notifications.map((n) => ({ id: n.id, title: n.title, body: n.body, when: when(n.created_at), read: n.read }))}
          />
        </div>

        <Avatar name={vp.full_name} photoUrl={photoUrl} size="xl" className="mt-6" />

        <div className="mt-6 text-center">
          <div className="text-xs font-medium uppercase tracking-widest text-gray-500">Hours today</div>
          <div className="mt-1 text-4xl font-bold">
            <HoursToday
              minutes={Math.round(status.hoursToday * 60)}
              openSinceMs={working && openSince ? openSince.getTime() : null}
              nowMs={now.getTime()}
            />
          </div>
        </div>

        <div className="mt-6 flex w-full flex-col items-center gap-3">
          {status.kind === "stale" && (
            <p className="max-w-sm rounded-lg bg-amber-50 px-3 py-2 text-center text-sm text-amber-900">
              Your entry from {status.since} reached 24 hours with no clock-out, so it was closed and marked &quot;No clock-out&quot;. Clock in again to start a new one.
            </p>
          )}
          {status.kind === "leave" && !open && (
            <p className="max-w-sm rounded-lg bg-teal-50 px-3 py-2 text-center text-sm text-teal-800">You are on approved time off today.</p>
          )}
          <ClockControls
            token={token}
            clients={clients.map((c) => ({ id: c.id, name: clientName(c) }))}
            clockedIn={Boolean(open)}
            sinceLabel={openSince ? clockLabel(openSince, tz) : ""}
            onBreak={Boolean(overview.open_break)}
            breakSinceLabel={overview.open_break ? clockLabel(new Date(overview.open_break.started_at), tz) : ""}
            workingClientName={open?.client_id ? (clients.find((c) => c.id === open.client_id) ? clientName(clients.find((c) => c.id === open.client_id)!) : null) : null}
          />
        </div>

        {clients.length > 0 && (
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {clients.map((c) => (
              <div key={c.id} className="flex items-center gap-3 rounded-xl bg-white px-4 py-3 text-sm font-medium shadow-sm ring-1 ring-slate-100">
                {c.logo_path ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/vp/${token}/logo/${c.id}?v=${encodeURIComponent(c.logo_path)}`} alt="" className="h-8 w-8 rounded-lg object-cover" />
                ) : (
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-gray-500">
                    <BriefcaseIcon className="h-4 w-4" />
                  </span>
                )}
                {clientName(c)}
              </div>
            ))}
          </div>
        )}

        <Link
          href={`/vp/${token}/hours`}
          className="mt-8 rounded-xl border-2 border-blue-600 px-5 py-2.5 text-sm font-medium text-blue-700 transition hover:bg-blue-50"
        >
          View my hours &amp; time off
        </Link>
      </section>
    </main>
  );
}
