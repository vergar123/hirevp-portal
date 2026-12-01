import Link from "next/link";
import { Avatar } from "@/app/_components/avatar";
import { DecideForm } from "./decide-form";

export type LeaveRowView = {
  id: string;
  vpId: string;
  vpName?: string;
  vpPhoto?: string | null;
  type_name: string;
  start_date: string;
  end_date: string;
  days: number;
  status: string;
  note: string | null;
  decision_note: string | null;
  decided_by_name?: string | null;
  created_at: string;
  attachments: { id: string; file_name: string; path?: string }[];
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmt = (key: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(key);
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : key;
};
const STATUS: Record<string, string> = {
  approved: "bg-green-600 text-white",
  pending: "bg-amber-100 text-amber-800",
  denied: "bg-red-100 text-red-700",
  cancelled: "bg-gray-200 text-gray-600",
};

export function LeaveTable({ rows, showVp }: { rows: LeaveRowView[]; showVp: boolean }) {
  if (rows.length === 0) return <p className="px-5 py-6 text-sm text-gray-500">No requests.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[44rem] text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-gray-600">
          <tr>
            {showVp && <th className="px-5 py-3">VP</th>}
            <th className="px-5 py-3">Date range</th>
            <th className="px-3 py-3">Type</th>
            <th className="px-3 py-3">Days</th>
            <th className="px-3 py-3">Status</th>
            <th className="px-3 py-3">Requested</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.id} className="align-top">
              {showVp && (
                <td className="px-5 py-4">
                  <Link href={`/admin/vps/${r.vpId}`} className="flex items-center gap-2 font-medium hover:text-blue-700">
                    <Avatar name={r.vpName ?? "VP"} photoUrl={r.vpPhoto ? `/admin/files/${r.vpPhoto}` : null} size="sm" />
                    {r.vpName}
                  </Link>
                </td>
              )}
              <td className="px-5 py-4">
                <div className="font-medium">{r.start_date === r.end_date ? fmt(r.start_date) : `${fmt(r.start_date)} - ${fmt(r.end_date)}`}</div>
                {r.note && <div className="mt-1 max-w-64 text-xs text-gray-500">&ldquo;{r.note}&rdquo;</div>}
                {r.decided_by_name && r.status !== "pending" && r.status !== "cancelled" && <div className="mt-1 max-w-64 text-xs text-gray-500">{r.status === "approved" ? "Approved" : "Denied"} by {r.decided_by_name}</div>}
                {r.decision_note && <div className="mt-1 max-w-64 text-xs text-gray-500">Decision note: {r.decision_note}</div>}
                {r.attachments.length > 0 && (
                  <ul className="mt-2 space-y-1 text-xs">
                    {r.attachments.map((a) => (
                      <li key={a.id}>{a.path ? <a href={`/admin/files/${a.path}`} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline">{a.file_name}</a> : a.file_name}</li>
                    ))}
                  </ul>
                )}
              </td>
              <td className="px-3 py-4"><span className="rounded-full border px-2.5 py-1 text-xs">{r.type_name}</span></td>
              <td className="px-3 py-4">{r.days}</td>
              <td className="px-3 py-4">
                <span className={`inline-block rounded-full px-3 py-1 text-xs font-semibold capitalize ${STATUS[r.status] ?? ""}`}>{r.status}</span>
                {r.status === "pending" && <div className="mt-3 w-56"><DecideForm requestId={r.id} /></div>}
              </td>
              <td className="px-3 py-4 text-gray-600">{fmt(r.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
