import Link from "next/link";
import { ADMIN_TIMEZONE, ADMIN_TIMEZONE_LABEL } from "@/lib/attendance-rules";
import { Avatar } from "@/app/_components/avatar";
import { InstantSearch, ListBody, QLink, SearchBox } from "@/app/_components/instant-search";
import { loadAlerts, loadClients, loadVpDirectory, type AdminAlert, type VpWithStatus } from "@/lib/data";
import { formatHHMM } from "@/lib/duration";
import { clockLabel, type VpKind } from "@/lib/schedule";
import { RANK, needsAttention, pillText } from "@/lib/vp-display";
import { lateMessage, overdueMessage, staleMessage, whatsappUrl } from "@/lib/whatsapp";
import { BriefcaseIcon, ChatIcon } from "../icons";
import { getTimeZones } from "@/lib/validation";
import { LoadError } from "../load-error";
import { VpModal } from "./vp-modal";

/* ==========================================================================
   Look and feel
   ========================================================================== */

const PAGE_SIZE = 100000; // one long list: scroll instead of paging
type SortKey = "vp" | "client" | "status" | "type" | "hours";

const BREAK_PILL = { box: "bg-amber-100 text-amber-900", dot: "bg-amber-500" };
const ALERT_CHIP: Record<AdminAlert["kind"], string> = {
  delete_request: "Delete request",
  reset_due: "Reset time off",
  credits_due: "Add credits",
};

const PILL: Record<VpKind, { box: string; dot: string }> = {
  overdue: { box: "bg-orange-100 text-orange-800", dot: "bg-orange-500" },
  stale: { box: "bg-red-100 text-red-700", dot: "bg-red-600" },
  late: { box: "bg-red-100 text-red-700", dot: "bg-red-600" },
  ontime: { box: "bg-green-100 text-green-700", dot: "bg-green-600" },
  soon: { box: "bg-blue-100 text-blue-700", dot: "bg-blue-500" },
  done: { box: "bg-gray-200 text-gray-600", dot: "bg-gray-400" },
  unscheduled: { box: "bg-gray-200 text-gray-600", dot: "bg-gray-400" },
  flexible: { box: "bg-indigo-100 text-indigo-700", dot: "bg-indigo-500" },
  leave: { box: "bg-teal-100 text-teal-800", dot: "bg-teal-500" },
};

/* ==========================================================================
   Helpers
   ========================================================================== */

const clientName = (c: { contact_name: string | null; company_name: string }) => c.contact_name || c.company_name;

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
}

type ListParams = { q: string; sort: SortKey; dir: string; page: number; attention: boolean };

function buildHref(p: ListParams, overrides: Partial<ListParams> = {}, extra: Record<string, string> = {}) {
  const x = { ...p, ...overrides };
  const params = new URLSearchParams();
  if (x.q) params.set("q", x.q);
  if (x.attention) params.set("attention", "1");
  if (x.sort !== "vp") params.set("sort", x.sort);
  if (x.dir !== "asc") params.set("dir", x.dir);
  if (x.page > 1) params.set("page", String(x.page));
  for (const [k, v] of Object.entries(extra)) params.set(k, v);
  const qs = params.toString();
  return qs ? `/admin/vps?${qs}` : "/admin/vps";
}

const clientLabel = (row: VpWithStatus, id: string) => row.clients.find((c) => c.id === id)?.company_name ?? "";

function StatusBlock({ row }: { row: VpWithStatus }) {
  const { live: d, clients } = row;
  const base = "flex min-w-0 flex-1 flex-col items-center justify-center px-3 text-center";

  if ((d.kind === "ontime" || d.kind === "late") && d.onBreak) {
    return (
      <div className={`${base} bg-amber-500 text-white`}>
        <span className="text-sm font-bold tracking-wide">BREAK</span>
        {d.since && <span className="text-xs opacity-90">in since {d.since}</span>}
      </div>
    );
  }
  if (d.kind === "ontime" || d.kind === "late") {
    const who = clients.length === 0 ? null : clientName(clients[0]) + (clients.length > 1 ? ` +${clients.length - 1}` : "");
    return (
      <div className={`${base} bg-green-600 text-white`}>
        <span className="text-xs">{who ? "Working for" : "Clocked in"}</span>
        <span className="w-full truncate text-sm font-semibold">{who ?? "No client yet"}</span>
        {d.since && <span className="text-xs opacity-90">since {d.since}</span>}
      </div>
    );
  }
  if (d.kind === "overdue") {
    return (
      <div className={`${base} bg-red-600 text-white`}>
        <span className="text-sm font-semibold">Not clocked in</span>
        <span className="text-xs opacity-90">due {d.shift}</span>
      </div>
    );
  }
  if (d.kind === "stale") {
    return (
      <div className={`${base} bg-red-600 text-white`}>
        <span className="text-sm font-semibold">No clock-out</span>
        <span className="text-xs opacity-90">in {d.since}</span>
      </div>
    );
  }
  return (
    <div className={`${base} bg-gray-200 text-gray-600`}>
      <span className="text-sm font-semibold">{d.kind === "unscheduled" ? "No schedule" : d.kind === "flexible" ? "Flexible" : "Idle"}</span>
    </div>
  );
}

function followUpLink(row: VpWithStatus): string | null {
  const { live: d, full_name, phone } = row;
  const message =
    d.kind === "overdue"
      ? overdueMessage(full_name, d.shift)
      : d.kind === "stale"
        ? staleMessage(full_name, d.since ?? "")
        : lateMessage(full_name, d.shift, d.lateMinutes ?? 0);
  // WHATSAPP_TEST_NUMBER (in .env.local) sends every chat to YOUR number while you are testing
  return whatsappUrl(process.env.WHATSAPP_TEST_NUMBER || phone || "", message);
}

/* ==========================================================================
   Page
   ========================================================================== */

export default async function VpsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;

  const q = first(sp.q).trim().slice(0, 100);
  const sortParam = first(sp.sort);
  const sortKey: SortKey = sortParam === "client" || sortParam === "status" || sortParam === "type" || sortParam === "hours" ? sortParam : "vp";
  const ascending = first(sp.dir) !== "desc";
  const dir = ascending ? "asc" : "desc";
  const attention = first(sp.attention) === "1";

  const now = new Date();
  let allRows: VpWithStatus[];
  let alerts: AdminAlert[] = [];
  try {
    [allRows, alerts] = await Promise.all([loadVpDirectory(now), loadAlerts()]);
  } catch (error) {
    return <LoadError error={error} />;
  }

  const isNew = first(sp.new) === "1";
  let clientOptions: { id: string; name: string }[] = [];
  if (isNew) {
    try {
      clientOptions = (await loadClients())
        .filter((c) => c.status === "active")
        .map((c) => ({ id: c.id, name: c.contact_name ? `${c.company_name} (${c.contact_name})` : c.company_name }));
    } catch (error) {
      return <LoadError error={error} />;
    }
  }

  const alertsByVp = new Map<string, AdminAlert[]>();
  for (const a of alerts.filter((x) => !x.dismissed)) alertsByVp.set(a.vp_id, [...(alertsByVp.get(a.vp_id) ?? []), a]);
  const attentionCount = allRows.filter((r) => needsAttention(r.live.kind)).length;
  // the search text and the paging are done in the browser (instant); the server only applies the attention filter
  const filtered = attention ? allRows.filter((r) => needsAttention(r.live.kind)) : allRows;

  const sign = ascending ? 1 : -1;
  const sorted = [...filtered].sort((a, b) => {
    const byName = a.full_name.localeCompare(b.full_name);
    if (sortKey === "status") return sign * (RANK[a.live.kind] - RANK[b.live.kind]) || byName;
    if (sortKey === "client") {
      const ca = a.clients.map((c) => c.company_name).sort((x, y) => x.localeCompare(y))[0];
      const cb = b.clients.map((c) => c.company_name).sort((x, y) => x.localeCompare(y))[0];
      if (!ca !== !cb) return ca ? -1 : 1; // VPs without a client always go last
      return sign * (ca ?? "").localeCompare(cb ?? "") || byName;
    }
    if (sortKey === "type") return sign * ((a.employmentType === "part_time" ? 1 : 0) - (b.employmentType === "part_time" ? 1 : 0)) || byName;
    if (sortKey === "hours") return sign * (a.live.hoursToday - b.live.hoursToday) || byName;
    return sign * byName;
  });

  const initialPage = Math.max(1, Math.floor(Number(first(sp.page))) || 1);

  const base: ListParams = { q: "", sort: sortKey, dir, page: 1, attention }; // links never carry the search text (the browser adds it)
  const sortHref = (key: SortKey) =>
    buildHref(base, { sort: key, dir: sortKey === key && ascending ? "desc" : "asc", page: 1 });
  const arrow = (key: SortKey) => (sortKey === key ? (ascending ? " ▲" : " ▼") : "");

  // phones: each VP is a stacked card; from lg: the table layout with a header row
  const COLS = "lg:grid-cols-[minmax(0,2.4fr)_minmax(0,1.5fr)_minmax(0,2.6fr)_9rem] lg:gap-4";
  const GRID = `grid grid-cols-1 gap-3 ${COLS}`;
  const pagerLink = "rounded-lg border border-blue-200 px-3 py-1.5 text-blue-700 transition hover:bg-blue-50";

  const items = sorted.map((row) => {
            const d = row.live;
            const whatsapp = needsAttention(d.kind) ? followUpLink(row) : null;
            const onBreak = Boolean(d.onBreak) && (d.kind === "ontime" || d.kind === "late");
            const pill = onBreak ? BREAK_PILL : PILL[d.kind];
            const rowAlerts = alertsByVp.get(row.id) ?? [];

            const node = (
              // No border: a soft tinted card that turns light blue (with a lift) on hover.
              // The whole row opens the VP's profile: the name is a link stretched over the row
              // (after:inset-0). Things that must stay hoverable/clickable on top get `relative z-10`.
              <div
                key={row.id}
                className={`${GRID} group relative items-center rounded-2xl bg-slate-50 p-3 transition-all duration-150 hover:bg-blue-100/70 hover:shadow-md`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar name={row.full_name} photoUrl={row.photoPath ? `/admin/files/${row.photoPath}` : null} />
                  <div className="min-w-0 space-y-1.5">
                    <Link
                      href={`/admin/vps/${row.id}`}
                      className="block truncate rounded-lg text-base font-semibold text-gray-900 transition-colors after:absolute after:inset-0 after:rounded-2xl after:content-[''] group-hover:text-blue-600 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-blue-500"
                    >
                      {row.full_name}
                    </Link>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div
                        title={pillText(d)}
                        className={`relative z-10 inline-flex max-w-full items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${pill.box}`}
                      >
                        <span className={`h-2 w-2 shrink-0 rounded-full ${pill.dot}`} />
                        <span className="truncate">{pillText(d)}{d.perClient && d.perClient.length > 1 && d.scheduleClientId ? ` · ${clientLabel(row, d.scheduleClientId)}` : ""}</span>
                      </div>
                      <span
                        title={row.employmentType === "part_time" ? "Part-time" : "Full-time"}
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${row.employmentType === "part_time" ? "bg-violet-100 text-violet-800" : "bg-sky-100 text-sky-800"}`}
                      >
                        {row.employmentType === "part_time" ? "Part-time" : "Full-time"}
                      </span>
                      {rowAlerts.map((a) => (
                        <span key={a.kind + (a.request_id ?? "")} title={a.title} className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800">
                          {ALERT_CHIP[a.kind]}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex min-w-0 items-center gap-2 text-sm">
                  {row.clients.length === 0 ? (
                    <span className="text-gray-400">No clients</span>
                  ) : (
                    <>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-gray-500 shadow-sm">
                        <BriefcaseIcon className="h-4 w-4" />
                      </span>
                      <span
                        className="relative z-10 truncate font-medium text-gray-800"
                        title={row.clients.map((c) => c.company_name).join(", ")}
                      >
                        {row.clients.map(clientName).join(" / ")}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex h-16 overflow-hidden rounded-xl shadow-sm">
                  <StatusBlock row={row} />
                  <div className="flex w-28 shrink-0 flex-col items-center justify-center bg-blue-600 px-2 text-center text-white">
                    <span className="text-base font-semibold tabular-nums">{formatHHMM(d.hoursToday)}</span>
                    <span className="text-xs opacity-90">hrs today</span>
                  </div>
                </div>

                <div>
                  {needsAttention(d.kind) ? (
                    whatsapp ? (
                      <a
                        href={whatsapp}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Message ${row.full_name} on WhatsApp (opens in a new tab)`}
                        className="relative z-10 inline-flex items-center gap-2 rounded-lg border border-green-600 bg-white px-3 py-2 text-sm font-medium text-green-700 transition hover:bg-green-600 hover:text-white hover:shadow-sm"
                      >
                        <ChatIcon className="h-4 w-4" />
                        WhatsApp
                      </a>
                    ) : (
                      <span
                        title="No valid WhatsApp number on file"
                        className="inline-flex cursor-not-allowed items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-400"
                      >
                        <ChatIcon className="h-4 w-4" />
                        No number
                      </span>
                    )
                  ) : (
                    <span className="text-gray-400">-</span>
                  )}
                </div>
              </div>
            );
            const text = [row.full_name, ...row.clients.flatMap((c) => [c.company_name, c.contact_name ?? ""])].join(" ").toLowerCase();
            return { key: row.id, text, node };
  });

  return (
    <InstantSearch initialQ={q} initialPage={initialPage}>
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Virtual professionals</h1>
          <span className="whitespace-nowrap rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
            {ADMIN_TIMEZONE_LABEL}: {clockLabel(now, ADMIN_TIMEZONE)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <QLink
            href={buildHref(base, { attention: !attention, page: 1 })}
            aria-pressed={attention}
            className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition ${
              attention
                ? "border-red-600 bg-red-600 text-white hover:bg-red-700"
                : "border-red-300 bg-white text-red-700 hover:bg-red-50"
            }`}
          >
            Needs attention
            <span
              className={`rounded-full px-2 py-0.5 text-xs ${
                attention ? "bg-white text-red-700" : "bg-red-100 text-red-700"
              }`}
            >
              {attentionCount}
            </span>
          </QLink>
          <Link
            href={buildHref(base, {}, { new: "1" })}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700"
          >
            <span aria-hidden="true" className="text-base leading-none">+</span>
            Add new VP
          </Link>
          <SearchBox placeholder="Search VP or client" ariaLabel="Search virtual professionals" />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Sort the list">
        <span className="text-gray-500">Sort by</span>
        {([["vp", "Name"], ["client", "Client"], ["status", "Working status"], ["type", "Full-time / Part-time"]] as const).map(([key, label]) => (
          <QLink
            key={key}
            href={sortHref(key)}
            aria-pressed={sortKey === key}
            className={`rounded-full border px-3 py-1 transition ${sortKey === key ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-gray-700 hover:border-blue-300 hover:text-blue-700"}`}
          >
            {label}{arrow(key)}
          </QLink>
        ))}
      </div>

      <ListBody
        items={items}
        pageSize={PAGE_SIZE}
        noun="VPs"
        pagerClassName={pagerLink}
        header={
          <div
            className={`hidden lg:grid ${COLS} rounded-xl bg-slate-100 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-600`}
          >
            <QLink href={sortHref("vp")} className="transition hover:text-blue-700">
              Virtual professional{arrow("vp")}
            </QLink>
            <span>Clients</span>
            <div className="flex">
              <QLink href={sortHref("status")} className="flex-1 transition hover:text-blue-700">
                Status{arrow("status")}
              </QLink>
              <QLink href={sortHref("hours")} className="w-28 text-center transition hover:text-blue-700">
                Hours{arrow("hours")}
              </QLink>
            </div>
            <span>Follow-up</span>
          </div>
        }
        noItemsText="No virtual professionals yet."
        noMatchText="No virtual professionals match."
        emptyExtra={attention ? <QLink href="/admin/vps" className="ml-2 text-blue-700 underline">Clear filters</QLink> : undefined}
      />
      {isNew && <VpModal key="new" open closeHref={buildHref(base)} clients={clientOptions} zones={getTimeZones()} />}
    </div>
    </InstantSearch>
  );
}
