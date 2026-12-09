import Link from "next/link";
import { Avatar } from "@/app/_components/avatar";
import { TrashIcon } from "../icons";
import { LeaveDialog } from "./leave-dialog";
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
  pay_kind?: string | null;
  pay_by_client?: boolean;
  uses_credits?: boolean;
  delete_requested_at?: string | null;
  delete_request_note?: string | null;
  attachments: { id: string; file_name: string; path?: string }[];
};

const BTN = "cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium transition";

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

// Hidden until the row is hovered (or focused, or on a touch screen): it takes no space while hidden and opens smoothly
function HoverReveal({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`grid grid-rows-[0fr] opacity-0 transition-[grid-template-rows,opacity] duration-300 ease-out group-hover:grid-rows-[1fr] group-hover:opacity-100 group-focus-within:grid-rows-[1fr] group-focus-within:opacity-100 motion-reduce:transition-none [@media(hover:none)]:grid-rows-[1fr] [@media(hover:none)]:opacity-100 ${className}`}>
      <div className="-mx-1 min-h-0 overflow-hidden px-1">
        <div className="pb-1 pt-3">{children}</div>
      </div>
    </div>
  );
}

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
            <tr key={r.id} className="group align-top">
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
              <td className="px-3 py-4">
                <span className="inline-block whitespace-nowrap rounded-full border px-2.5 py-1 text-xs">{r.type_name}</span>
                {r.status === "approved" && (r.pay_kind === "unpaid" || r.pay_kind === "paid") && (
                  <span title={r.pay_kind === "unpaid" ? "Unpaid time off" : "Paid time off"} className={`ml-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold ${r.pay_kind === "unpaid" ? "bg-orange-100 text-orange-800" : "bg-emerald-100 text-emerald-800"}`}>{r.pay_kind === "unpaid" ? "UTO" : "PTO"}</span>
                )}
                {r.uses_credits === false && <div className="mt-1 text-[11px] text-gray-500">Does not use credits</div>}
              </td>
              <td className="px-3 py-4">{r.days}</td>
              <td className="px-3 py-4">
                <span className={`inline-block rounded-full px-3 py-1 text-xs font-semibold capitalize ${STATUS[r.status] ?? ""}`}>{r.status}</span>
                {r.status === "pending" && <HoverReveal className="w-56"><DecideForm requestId={r.id} payByClient={Boolean(r.pay_by_client)} /></HoverReveal>}
                {r.delete_requested_at && (
                  <div className="mt-3 w-56 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                    <div className="font-semibold">VP asked to delete this leave</div>
                    {r.delete_request_note && <div className="mt-1">&ldquo;{r.delete_request_note}&rdquo;</div>}
                    <div className="mt-2 flex gap-2">
                      <LeaveDialog op="approve-delete-request" requestId={r.id} vpId={r.vpId} buttonLabel="Delete it" buttonClassName={`${BTN} border-red-600 bg-red-600 text-white hover:bg-red-700`} title="Delete this leave?" message="The leave is removed for the VP and the client, and any credits it used are given back." confirmLabel="Delete" danger />
                      <LeaveDialog op="decline-delete-request" requestId={r.id} vpId={r.vpId} buttonLabel="Keep it" buttonClassName={`${BTN} border-slate-300 bg-white text-gray-700 hover:bg-slate-50`} title="Keep this leave?" message="The request to delete is declined; the leave stays as it is." confirmLabel="Keep the leave" />
                    </div>
                  </div>
                )}
                <HoverReveal>
                  <LeaveDialog op="delete" requestId={r.id} vpId={r.vpId} buttonLabel={<TrashIcon className="h-4 w-4" />} buttonTitle="Delete this leave" buttonClassName="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-red-200 bg-white text-red-600 transition hover:bg-red-50" title="Delete this leave?" message={<>This removes <b>{r.type_name}</b> ({r.start_date === r.end_date ? fmt(r.start_date) : `${fmt(r.start_date)} - ${fmt(r.end_date)}`}) for the VP and the client, and gives back any credits it used. A record is kept for the admins.</>} confirmLabel="Delete leave" danger />
                </HoverReveal>
              </td>
              <td className="px-3 py-4 text-gray-600">{fmt(r.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
