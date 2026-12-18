import Link from "next/link";
import { loadAlerts, type AdminAlert } from "@/lib/data";
import { LoadError } from "../load-error";
import { DismissAllButton } from "./dismiss-all-button";
import { DismissButton } from "./dismiss-button";

const KIND: Record<AdminAlert["kind"], { label: string; tone: string; action: string; href: (a: AdminAlert) => string }> = {
  delete_request: { label: "Delete request", tone: "bg-red-100 text-red-800", action: "Open VP", href: (a) => `/admin/vps/${a.vp_id}` },
  reset_due: { label: "1 year: reset", tone: "bg-orange-100 text-orange-800", action: "Open VP", href: (a) => `/admin/vps/${a.vp_id}` },
  credits_due: { label: "Add credits", tone: "bg-blue-100 text-blue-800", action: "Open VP", href: (a) => `/admin/vps/${a.vp_id}` },
};

export default async function NotificationsPage() {
  let alerts: AdminAlert[];
  try {
    alerts = await loadAlerts();
  } catch (error) {
    return <LoadError error={error} />;
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
        <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
        <p className="text-sm text-gray-600">These clear themselves once you handle them (a delete request when you answer it, a reset when you reset, credits when you add them). Press X to dismiss one: it turns light gray and stops counting.</p>
        </div>
        {alerts.some((a) => !a.dismissed) && <DismissAllButton count={alerts.filter((a) => !a.dismissed).length} />}
      </div>
      {alerts.length === 0 ? (
        <p className="rounded-xl bg-slate-50 px-4 py-6 text-sm text-gray-600">Nothing needs your attention.</p>
      ) : (
        <ul className="space-y-2">
          {alerts.map((a) => {
            const k = KIND[a.kind];
            return (
              <li key={a.key} className={`flex flex-wrap items-center gap-3 rounded-2xl bg-slate-50 p-4 ${a.dismissed ? "opacity-50" : ""}`}>
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${a.dismissed ? "bg-gray-200 text-gray-600" : k.tone}`}>{k.label}</span>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{a.title}</div>
                  <div className="text-sm text-gray-600">{a.body}</div>
                </div>
                <Link href={k.href(a)} className="rounded-lg border border-blue-600 bg-white px-4 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-50">{k.action}</Link>
                {!a.dismissed && <DismissButton alertKey={a.key} className="text-gray-500" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
