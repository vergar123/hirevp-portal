"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// `ready: false` tabs are shown greyed out and cannot be clicked. Flip to true to switch a tab back on.
// "Time off" is switched off on purpose for now (the page itself still exists at /admin/time-off).
const NAV = [
  { href: "/admin/vps", label: "Virtual Professionals", ready: true },
  { href: "/admin/clients", label: "Clients", ready: true },
  { href: "/admin/time-off", label: "Time off", ready: false },
  { href: "/admin/export", label: "Export", ready: true },
  { href: "/admin/admins", label: "Admins", ready: true },
  { href: "/admin/archives", label: "Archives", ready: true },
];

export function AdminNav({ alertCount = 0 }: { alertCount?: number }) {
  const pathname = usePathname();

  return (
    <nav className="flex items-center gap-1 text-sm">
      {NAV.map((item) => {
        if (!item.ready) {
          return (
            <span
              key={item.href}
              aria-disabled="true"
              title="Temporarily disabled"
              className="flex cursor-not-allowed items-center gap-2 rounded-lg px-4 py-2 font-medium text-gray-400"
            >
              {item.label}
              <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] uppercase tracking-wide">
                Off
              </span>
            </span>
          );
        }
        const active = pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`rounded-lg px-4 py-2 font-medium transition ${
              active ? "bg-blue-100 text-blue-700" : "text-gray-700 hover:bg-blue-50 hover:text-blue-700"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
      <Link
        href="/admin/notifications"
        aria-label={`Notifications${alertCount ? `, ${alertCount} need attention` : ""}`}
        aria-current={pathname.startsWith("/admin/notifications") ? "page" : undefined}
        className={`ml-1 flex items-center gap-2 rounded-lg px-4 py-2 font-medium transition ${
          pathname.startsWith("/admin/notifications") ? "bg-blue-100 text-blue-700" : "text-gray-700 hover:bg-blue-50 hover:text-blue-700"
        }`}
      >
        Notifications
        {alertCount > 0 && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">{alertCount > 99 ? "99+" : alertCount}</span>}
      </Link>
    </nav>
  );
}
