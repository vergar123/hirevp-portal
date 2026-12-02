import Link from "next/link";
import { Avatar } from "@/app/_components/avatar";
import { ArchiveDialog } from "@/app/admin/archive-dialog";
import { loadArchives } from "@/lib/data";
import { LoadError } from "../load-error";

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
}

const FILTERS = [
  ["all", "All"],
  ["vp", "VPs"],
  ["client", "Clients"],
] as const;

export default async function ArchivesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = first(sp.q).trim().slice(0, 100);
  const kindRaw = first(sp.kind);
  const kind = kindRaw === "vp" || kindRaw === "client" ? kindRaw : "all";

  let items;
  try {
    items = await loadArchives();
  } catch (error) {
    return <LoadError error={error} />;
  }
  const needle = q.toLowerCase();
  const shown = items.filter((i) => (kind === "all" || i.kind === kind) && (!needle || i.name.toLowerCase().includes(needle) || (i.sub ?? "").toLowerCase().includes(needle)));
  const href = (k: string) => `/admin/archives?${new URLSearchParams({ ...(q ? { q } : {}), ...(k !== "all" ? { kind: k } : {}) }).toString()}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Archives</h1>
          <p className="text-sm text-gray-600">Archived VPs and clients are hidden everywhere else. Restore one to bring it (and its links) back.</p>
        </div>
        <form action="/admin/archives" method="get" className="flex gap-2">
          {kind !== "all" && <input type="hidden" name="kind" value={kind} />}
          <input name="q" defaultValue={q} placeholder="Search archived VPs or clients" aria-label="Search archives" className="w-72 rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm outline-none transition focus:ring-2 focus:ring-blue-500" />
          <button type="submit" className="cursor-pointer rounded-lg border border-blue-600 bg-white px-4 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-50">Search</button>
        </form>
      </div>

      <nav className="flex gap-2" aria-label="Filter archives">
        {FILTERS.map(([k, label]) => (
          <Link key={k} href={href(k)} aria-current={kind === k ? "page" : undefined} className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${kind === k ? "bg-blue-600 text-white" : "bg-slate-100 text-gray-700 hover:bg-blue-50 hover:text-blue-700"}`}>
            {label}
          </Link>
        ))}
      </nav>

      {shown.length === 0 ? (
        <p className="rounded-xl bg-slate-50 px-4 py-6 text-sm text-gray-600">{q || kind !== "all" ? "Nothing archived matches." : "Nothing is archived."}</p>
      ) : (
        <ul className="space-y-2">
          {shown.map((i) => (
            <li key={`${i.kind}-${i.id}`} className="flex items-center gap-3 rounded-2xl bg-slate-50 p-3">
              <Avatar name={i.name} photoUrl={null} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{i.name}</div>
                <div className="truncate text-xs text-gray-600">
                  <span className={`mr-2 rounded-full px-2 py-0.5 font-semibold ${i.kind === "vp" ? "bg-sky-100 text-sky-800" : "bg-violet-100 text-violet-800"}`}>{i.kind === "vp" ? "VP" : "Client"}</span>
                  {i.sub ? `${i.sub} · ` : ""}archived {new Date(i.archivedAt).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "Asia/Manila" })}
                </div>
              </div>
              <ArchiveDialog
                kind={i.kind}
                id={i.id}
                archived={false}
                buttonLabel="Restore"
                buttonClassName="cursor-pointer rounded-lg border border-blue-600 bg-white px-4 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-50"
                title={`Restore ${i.name}?`}
                message={i.kind === "vp" ? "They come back to the VP list, searches and their clients' pages. Their dashboard link works again." : "The client comes back to the Clients list and the VP pages. Their dashboard link works again."}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
