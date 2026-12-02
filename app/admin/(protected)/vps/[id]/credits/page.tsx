import Link from "next/link";
import { notFound } from "next/navigation";
import { loadCreditHistory, loadVpProfile } from "@/lib/data";
import { isUuid } from "@/lib/validation";
import { ArrowLeftIcon } from "../../../icons";
import { LoadError } from "../../../load-error";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmt = (key: string | null) => {
  const m = key ? /^(\d{4})-(\d{2})-(\d{2})/.exec(key) : null;
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : "now";
};
const STATUS: Record<string, string> = {
  approved: "bg-green-600 text-white",
  pending: "bg-amber-100 text-amber-800",
  denied: "bg-red-100 text-red-700",
  cancelled: "bg-gray-200 text-gray-600",
};

// The permanent record: every credit period of one VP (also after resets), the credits added, and every request filed in it.
export default async function CreditsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  let profile, periods;
  try {
    [profile, periods] = await Promise.all([loadVpProfile(id, new Date(), null), loadCreditHistory(id)]);
  } catch (error) {
    return <LoadError error={error} />;
  }
  if (!profile) notFound();

  return (
    <div className="space-y-5">
      <Link href={`/admin/vps/${id}`} aria-label="Back to the VP" className="inline-flex h-10 w-10 items-center justify-center rounded-full text-gray-600 transition hover:bg-blue-50 hover:text-blue-700">
        <ArrowLeftIcon className="h-5 w-5" />
      </Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Leave credits: {profile.vp.full_name}</h1>
        <p className="text-sm text-gray-600">Every period since the hire date ({fmt(profile.vp.hiredOn)}). A reset closes a period and keeps it here for good.</p>
      </div>

      {periods.map((p) => {
        const left = p.total - p.used;
        return (
          <section key={p.id} className="overflow-hidden rounded-2xl bg-white shadow-md ring-1 ring-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-3 p-5">
              <div>
                <h2 className="text-lg font-semibold">
                  {fmt(p.period_start)} - {p.open ? "today" : fmt(p.period_end)}
                  <span className={`ml-3 rounded-full px-2.5 py-0.5 text-xs font-semibold ${p.open ? "bg-green-100 text-green-800" : "bg-slate-200 text-gray-700"}`}>{p.open ? "Current" : "Closed"}</span>
                </h2>
                {!p.open && <p className="text-xs text-gray-600">Reset {p.closed_at ? new Date(p.closed_at).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "Asia/Manila" }) : ""}{p.closed_by_name ? ` by ${p.closed_by_name}` : ""}{p.reset_note ? ` · ${p.reset_note}` : ""}</p>}
              </div>
              <div className="flex gap-4 text-center text-sm">
                {([["Credits", p.total], ["Used", p.used], ["Left", left], ...(p.open ? [["Pending", p.pending]] : [])] as [string, number][]).map(([label, v]) => (
                  <div key={label}><div className="text-xl font-semibold tabular-nums">{v}</div><div className="text-xs uppercase tracking-wide text-gray-600">{label}</div></div>
                ))}
              </div>
            </div>

            <div className="grid gap-px border-t border-slate-100 bg-slate-100 lg:grid-cols-2">
              <div className="bg-white p-5">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-600">Credits added</h3>
                {p.entries.length === 0 ? <p className="text-sm text-gray-600">No credits were added in this period.</p> : (
                  <ul className="space-y-1.5 text-sm">
                    {p.entries.map((e) => (
                      <li key={e.id} className="flex justify-between gap-3">
                        <span><b className={e.days > 0 ? "text-green-700" : "text-red-700"}>{e.days > 0 ? "+" : ""}{e.days}</b> {e.reason ?? ""}</span>
                        <span className="shrink-0 text-xs text-gray-600">{e.by ?? ""} · {new Date(e.at).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "Asia/Manila" })}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="bg-white p-5">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-600">Leave filed in this period</h3>
                {p.requests.length === 0 ? <p className="text-sm text-gray-600">No leave was filed.</p> : (
                  <ul className="space-y-1.5 text-sm">
                    {p.requests.map((r) => (
                      <li key={r.id} className={`flex flex-wrap items-center justify-between gap-2 ${r.deleted_at ? "opacity-60" : ""}`}>
                        <span className={r.deleted_at ? "line-through" : ""}>
                          {r.type_name} · {r.start_date === r.end_date ? fmt(r.start_date) : `${fmt(r.start_date)} - ${fmt(r.end_date)}`} · {r.days}d
                          {!r.uses_credits && <span className="ml-1 text-xs text-gray-600">(no credits)</span>}
                        </span>
                        <span className="flex items-center gap-1.5">
                          {r.deleted_at ? <span className="rounded-full bg-gray-200 px-2 py-0.5 text-[11px] font-semibold text-gray-700">Deleted{r.deleted_by_name ? ` by ${r.deleted_by_name}` : ""}</span> : (
                            <>
                              {r.status === "approved" && r.pay_kind && <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${r.pay_kind === "unpaid" ? "bg-orange-100 text-orange-800" : "bg-emerald-100 text-emerald-800"}`}>{r.pay_kind === "unpaid" ? "UTO" : "PTO"}</span>}
                              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${STATUS[r.status] ?? ""}`}>{r.status}</span>
                            </>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
