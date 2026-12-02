import Link from "next/link";
import { loadLeaveBoard } from "@/lib/data";
import { LoadError } from "../load-error";
import { LeaveTable, type LeaveRowView } from "./leave-table";

const TABS = [
  ["pending", "Pending"],
  ["approved", "Approved"],
  ["denied", "Denied"],
  ["cancelled", "Cancelled"],
  ["delete_requested", "Delete requests"],
  ["all", "All"],
] as const;

export default async function TimeOffPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.status) ? sp.status[0] : sp.status;
  const status = TABS.some(([k]) => k === raw) ? String(raw) : "pending";

  let all;
  try {
    all = await loadLeaveBoard("all");
  } catch (error) {
    return <LoadError error={error} />;
  }
  const isDel = (r: { delete_requested_at: string | null }) => r.delete_requested_at !== null;
  const count = (k: string) => (k === "all" ? all.length : k === "delete_requested" ? all.filter(isDel).length : all.filter((r) => r.status === k).length);
  const rows: LeaveRowView[] = all
    .filter((r) => status === "all" || (status === "delete_requested" ? isDel(r) : r.status === status))
    .map((r) => ({ id: r.id, vpId: r.vp_id, vpName: r.vp_name, vpPhoto: r.vp_photo, type_name: r.type_name, start_date: r.start_date, end_date: r.end_date, days: r.days, status: r.status, note: r.note, decision_note: r.decision_note, decided_by_name: r.decided_by_name, created_at: r.created_at, pay_kind: r.pay_kind, pay_by_client: r.pay_by_client, delete_requested_at: r.delete_requested_at, delete_request_note: r.delete_request_note, attachments: r.attachments }));

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Time off requests</h1>
      <nav className="flex flex-wrap gap-2" aria-label="Filter by status">
        {TABS.map(([key, label]) => (
          <Link
            key={key}
            href={key === "pending" ? "/admin/time-off" : `/admin/time-off?status=${key}`}
            aria-current={status === key ? "page" : undefined}
            className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${status === key ? "bg-blue-600 text-white" : "bg-slate-100 text-gray-700 hover:bg-blue-50 hover:text-blue-700"}`}
          >
            {label} <span className="ml-1 text-xs opacity-80">{count(key)}</span>
          </Link>
        ))}
      </nav>
      <section className="overflow-hidden rounded-2xl bg-white shadow-md ring-1 ring-slate-100">
        <LeaveTable rows={rows} showVp />
      </section>
    </div>
  );
}
