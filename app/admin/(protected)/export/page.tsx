import { ADMIN_TIMEZONE, ADMIN_TIMEZONE_LABEL } from "@/lib/attendance-rules";
import { createClient } from "@/lib/supabase/server";
import { addDaysKey, localDateKey } from "@/lib/schedule";
import { isUuid } from "@/lib/validation";
import { LoadError } from "../load-error";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? (v[0] ?? "") : (v ?? ""));
const FIELD = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500";

export default async function ExportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const [vps, clients] = await Promise.all([
    supabase.from("vps").select("id, full_name, status").is("archived_at", null).order("full_name"),
    supabase.from("clients").select("id, company_name, contact_name").is("archived_at", null).order("company_name"),
  ]);
  if (vps.error || clients.error) return <LoadError error={vps.error ?? clients.error} />;

  const today = localDateKey(new Date(), ADMIN_TIMEZONE);
  const monthStart = today.slice(0, 8) + "01";
  const preVp = isUuid(first(sp.vp)) ? first(sp.vp) : "";
  const preClient = isUuid(first(sp.client)) ? first(sp.client) : "";

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Export hours</h1>
      <section className="max-w-2xl rounded-2xl bg-white p-6 shadow-md ring-1 ring-slate-100">
        <form action="/admin/export/download" method="get" className="space-y-5">
          <div className="grid grid-cols-2 gap-4">
            <label className="block text-sm"><span className="mb-1 block font-medium">From</span><input name="from" type="date" required defaultValue={monthStart} className={FIELD} /></label>
            <label className="block text-sm"><span className="mb-1 block font-medium">To</span><input name="to" type="date" required defaultValue={today} max={addDaysKey(today, 1)} className={FIELD} /></label>
          </div>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Virtual professional</span>
            <select name="vp" defaultValue={preVp} className={FIELD}>
              <option value="">All VPs</option>
              {(vps.data ?? []).map((v) => <option key={String(v.id)} value={String(v.id)}>{String(v.full_name)}{v.status !== "active" ? ` (${v.status})` : ""}</option>)}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Client</span>
            <select name="client" defaultValue={preClient} className={FIELD}>
              <option value="">All clients</option>
              {(clients.data ?? []).map((c) => <option key={String(c.id)} value={String(c.id)}>{String(c.company_name)}{c.contact_name ? ` (${c.contact_name})` : ""}</option>)}
            </select>
          </label>
          <p className="text-xs text-gray-500">Times are in {ADMIN_TIMEZONE_LABEL}; every duration is HH:MM. A range can be up to 366 days. Each export is recorded in the audit log.</p>
          <div className="flex flex-wrap gap-3">
            {[["xlsx", "Excel (.xlsx)"], ["csv", "CSV"], ["pdf", "PDF"]].map(([fmt, label]) => (
              <button key={fmt} type="submit" name="format" value={fmt} className="cursor-pointer rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-blue-700">{label}</button>
            ))}
          </div>
        </form>
      </section>
    </div>
  );
}
