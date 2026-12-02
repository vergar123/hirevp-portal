import Link from "next/link";
import { ADMIN_TIMEZONE, ADMIN_TIMEZONE_LABEL } from "@/lib/attendance-rules";
import { loadClients, loadVpDirectory, type ClientRecord, type VpWithStatus } from "@/lib/data";
import { clockLabel } from "@/lib/schedule";
import { chipFromStatus, type ChipTone } from "@/lib/vp-display";
import { Avatar } from "@/app/_components/avatar";
import { LiveSearch } from "@/app/_components/live-search";
import { LoadError } from "../load-error";
import { ClientModal } from "./client-modal";

const PAGE_SIZE = 10;
const MAX_VP_CHIPS = 3; // a client with more VPs shows the first three and a "+N" chip (hover to see the rest)
type SortKey = "client" | "company";

// Green = clocked in. Red = past their schedule and not clocked in.
// Gray = clocked out, or not scheduled to clock in yet.
const DOT: Record<ChipTone, string> = { working: "bg-green-600", break: "bg-amber-500", late: "bg-red-600", idle: "bg-gray-400" };
const CHIP: Record<ChipTone, string> = {
  working: "bg-green-600 text-white",
  break: "bg-amber-500 text-white",
  late: "bg-red-600 text-white",
  idle: "bg-gray-200 text-gray-600",
};

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
}

type ListParams = { q: string; sort: SortKey; dir: string; page: number };

function buildHref(p: ListParams, extra: Record<string, string> = {}) {
  const params = new URLSearchParams();
  if (p.q) params.set("q", p.q);
  if (p.sort !== "client") params.set("sort", p.sort);
  if (p.dir !== "asc") params.set("dir", p.dir);
  if (p.page > 1) params.set("page", String(p.page));
  for (const [k, v] of Object.entries(extra)) params.set(k, v);
  const qs = params.toString();
  return qs ? `/admin/clients?${qs}` : "/admin/clients";
}

// A VP who is not in the active directory (paused or offboarded) still shows, in gray
function chipFor(link: ClientRecord["vps"][number], directory: Map<string, VpWithStatus>) {
  const vp = directory.get(link.id);
  if (vp) return { name: vp.full_name, ...chipFromStatus(vp.live) };
  const label = link.status.charAt(0).toUpperCase() + link.status.slice(1);
  return { name: link.full_name, tone: "idle" as ChipTone, label, hint: `This VP is ${link.status}` };
}

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;

  const q = first(sp.q).trim().slice(0, 100);
  const sortKey: SortKey = first(sp.sort) === "company" ? "company" : "client";
  const ascending = first(sp.dir) !== "desc";
  const dir = ascending ? "asc" : "desc";

  const now = new Date();
  let all: ClientRecord[];
  let vpDirectory: VpWithStatus[];
  try {
    [all, vpDirectory] = await Promise.all([loadClients(), loadVpDirectory(now)]);
  } catch (error) {
    return <LoadError error={error} />;
  }
  const directory = new Map(vpDirectory.map((v) => [v.id, v]));

  const needle = q.toLowerCase();
  const filtered = needle
    ? all.filter(
        (c) =>
          c.company_name.toLowerCase().includes(needle) || (c.contact_name ?? "").toLowerCase().includes(needle)
      )
    : all;
  const sorted = [...filtered].sort((a, b) => {
    const av = sortKey === "client" ? (a.contact_name ?? a.company_name) : a.company_name;
    const bv = sortKey === "client" ? (b.contact_name ?? b.company_name) : b.company_name;
    return ascending ? av.localeCompare(bv) : bv.localeCompare(av);
  });

  const total = sorted.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const requestedPage = Math.max(1, Math.floor(Number(first(sp.page))) || 1);
  const page = Math.min(requestedPage, totalPages);
  const from = (page - 1) * PAGE_SIZE;
  const rows = sorted.slice(from, from + PAGE_SIZE);

  const base: ListParams = { q, sort: sortKey, dir, page };

  // The modal is driven by the URL: ?new=1 opens "Add", ?edit=ID opens "Edit"
  const editing = first(sp.edit) ? all.find((c) => c.id === first(sp.edit)) : undefined;
  const isNew = first(sp.new) === "1";
  const modalOpen = isNew || Boolean(editing);

  const sortHref = (key: SortKey) =>
    buildHref({ q, sort: key, dir: sortKey === key && ascending ? "desc" : "asc", page: 1 });
  const arrow = (key: SortKey) => (sortKey === key ? (ascending ? " ▲" : " ▼") : "");
  const GRID = "grid grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,3fr)_auto] gap-4";
  const pagerLink = "rounded-lg border border-blue-200 px-3 py-1.5 text-blue-700 transition hover:bg-blue-50";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Clients</h1>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
            {ADMIN_TIMEZONE_LABEL}: {clockLabel(now, ADMIN_TIMEZONE)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <LiveSearch
            path="/admin/clients"
            defaultValue={q}
            placeholder="Search client or company"
            ariaLabel="Search clients"
            keep={{ ...(sortKey !== "client" ? { sort: sortKey } : {}), ...(dir !== "asc" ? { dir } : {}) }}
          />
          <Link
            href={buildHref(base, { new: "1" })}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700"
          >
            <span aria-hidden="true" className="text-base leading-none">+</span>
            Add new client
          </Link>
        </div>
      </div>

      <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-gray-600">
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-green-600" /> Clocked in
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-red-600" /> Not clocked in, past schedule
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-gray-300" /> Clocked out / not scheduled yet
        </li>
      </ul>

      {rows.length === 0 && (
        <p className="text-sm text-gray-600">
          {q ? (
            <>
              No clients match &quot;{q}&quot;.{" "}
              <Link href="/admin/clients" className="text-blue-700 underline">
                Clear search
              </Link>
            </>
          ) : (
            "No clients yet."
          )}
        </p>
      )}

      {rows.length > 0 && (
        <div className="space-y-2">
          <div
            className={`${GRID} rounded-xl bg-slate-100 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-600`}
          >
            <Link href={sortHref("client")} className="transition hover:text-blue-700">
              Client{arrow("client")}
            </Link>
            <Link href={sortHref("company")} className="transition hover:text-blue-700">
              Company{arrow("company")}
            </Link>
            <span>Virtual professionals</span>
            <span />
          </div>

          {rows.map((c) => (
            // No border: a soft tinted card that turns light blue (with a lift) on hover, and the
            // whole row opens the client. The name is a link stretched over the row (after:inset-0).
            // Things that must stay clickable on top (VP chips, Edit) get `relative z-10`.
            <div
              key={c.id}
              className={`${GRID} group relative items-center rounded-2xl bg-slate-50 p-3 transition-all duration-150 hover:bg-blue-100/70 hover:shadow-md`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <Avatar name={c.contact_name || c.company_name} photoUrl={c.logoPath ? `/admin/files/${c.logoPath}` : null} />
                <div className="min-w-0">
                  <Link
                    href={`/admin/clients/${c.id}`}
                    className="block truncate rounded-lg text-base font-semibold text-gray-900 transition-colors after:absolute after:inset-0 after:rounded-2xl after:content-[''] group-hover:text-blue-600 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-blue-500"
                  >
                    {c.contact_name || "(no contact name)"}
                  </Link>
                  {c.contact_email && <div className="truncate text-xs text-gray-500">{c.contact_email}</div>}
                </div>
              </div>

              <div className="min-w-0 text-sm">
                <div className="truncate font-medium text-gray-800">{c.company_name}</div>
                {c.status !== "active" && (
                  <span className="mt-1 inline-block rounded bg-gray-200 px-2 py-0.5 text-xs capitalize text-gray-700">
                    {c.status}
                  </span>
                )}
              </div>

              <div className="flex min-w-0 flex-nowrap items-center gap-2">
                {c.vps.length === 0 && (
                  <span className="rounded-lg bg-white px-3 py-2 text-sm text-gray-500 shadow-sm">
                    No VPs assigned
                  </span>
                )}
                {c.vps.slice(0, MAX_VP_CHIPS).map((link) => {
                  const chip = chipFor(link, directory);
                  return (
                    <Link
                      key={link.id}
                      href={`/admin/vps/${link.id}`}
                      title={`${chip.name}: ${chip.hint} (click to open profile)`}
                      className={`relative z-10 block min-w-0 max-w-40 shrink rounded-lg px-3 py-2 text-sm transition hover:shadow-md hover:brightness-95 ${CHIP[chip.tone]}`}
                    >
                      <div className="truncate font-medium">{chip.name}</div>
                      <div className="truncate text-xs opacity-90">{chip.label}</div>
                    </Link>
                  );
                })}
                {c.vps.length > MAX_VP_CHIPS && (
                  <div className="group/more relative z-10 shrink-0">
                    <button
                      type="button"
                      aria-label={`${c.vps.length - MAX_VP_CHIPS} more virtual professionals`}
                      className="cursor-pointer rounded-lg bg-white px-3 py-2.5 text-sm font-semibold text-blue-700 shadow-sm ring-1 ring-blue-200 transition hover:bg-blue-50"
                    >
                      +{c.vps.length - MAX_VP_CHIPS}
                    </button>
                    <div className="invisible absolute right-0 top-full z-30 w-64 pt-1 opacity-0 transition group-hover/more:visible group-hover/more:opacity-100 group-focus-within/more:visible group-focus-within/more:opacity-100"><div className="rounded-xl bg-white p-2 shadow-xl ring-1 ring-slate-200">
                      {c.vps.slice(MAX_VP_CHIPS).map((link) => {
                        const chip = chipFor(link, directory);
                        return (
                          <Link key={link.id} href={`/admin/vps/${link.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-gray-800 transition hover:bg-blue-50">
                            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT[chip.tone]}`} />
                            <span className="min-w-0 flex-1 truncate">{chip.name}</span>
                            <span className="shrink-0 text-xs text-gray-600">{chip.label}</span>
                          </Link>
                        );
                      })}
                    </div></div>
                  </div>
                )}
              </div>

              <Link
                href={buildHref(base, { edit: c.id })}
                className="relative z-10 rounded-lg border border-blue-600 bg-white px-3 py-1.5 text-sm font-medium text-blue-700 transition hover:bg-blue-50"
              >
                Edit
              </Link>
            </div>
          ))}

          <div className="flex items-center justify-between pt-2 text-sm text-gray-600">
            <span>
              Showing {from + 1}-{from + rows.length} of {total}
            </span>
            <div className="flex gap-2">
              {page > 1 && (
                <Link href={buildHref({ ...base, page: page - 1 })} className={pagerLink}>
                  Previous
                </Link>
              )}
              {page < totalPages && (
                <Link href={buildHref({ ...base, page: page + 1 })} className={pagerLink}>
                  Next
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      <ClientModal
        key={editing ? editing.id : isNew ? "new" : "closed"}
        open={modalOpen}
        closeHref={buildHref(base)}
        vps={vpDirectory.map((v) => ({ id: v.id, full_name: v.full_name }))}
        initial={
          editing
            ? {
                id: editing.id,
                contactName: editing.contact_name ?? "",
                companyName: editing.company_name,
                contactEmail: editing.contact_email ?? "",
                contactPhone: editing.contact_phone ?? "",
                vpIds: editing.vps.map((v) => v.id),
                logoUrl: editing.logoPath ? `/admin/files/${editing.logoPath}` : null,
              }
            : undefined
        }
      />
    </div>
  );
}
