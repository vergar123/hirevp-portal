"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentType } from "react";
import { ArchiveIcon, BellIcon, BriefcaseIcon, BuildingIcon, CalendarIcon, DownloadIcon, ShieldIcon } from "./icons";

type Icon = ComponentType<{ className?: string }>;

// `ready: false` tabs are shown greyed out and cannot be clicked. Flip to true to switch a tab back on.
// "Time off" is switched off on purpose for now (the page itself still exists at /admin/time-off).
const NAV: { href: string; label: string; Icon: Icon; ready: boolean }[] = [
  { href: "/admin/vps", label: "Virtual Professionals", Icon: BriefcaseIcon, ready: true },
  { href: "/admin/clients", label: "Clients", Icon: BuildingIcon, ready: true },
  { href: "/admin/time-off", label: "Time off", Icon: CalendarIcon, ready: false },
  { href: "/admin/export", label: "Export", Icon: DownloadIcon, ready: true },
  { href: "/admin/admins", label: "Admins", Icon: ShieldIcon, ready: true },
  { href: "/admin/archives", label: "Archives", Icon: ArchiveIcon, ready: true },
];

const BASE = "flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-medium transition";

export function AdminNav({ alertCount = 0 }: { alertCount?: number }) {
  const pathname = usePathname();
  const tab = (active: boolean) => `${BASE} ${active ? "bg-blue-600 text-white shadow-sm" : "text-gray-700 hover:bg-blue-50 hover:text-blue-700"}`;

  return (
    <nav aria-label="Admin menu" className="-mx-1 flex min-w-0 items-center gap-1 overflow-x-auto px-1 py-1 text-sm [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {NAV.map(({ href, label, Icon, ready }) => {
        if (!ready) {
          return (
            <span key={href} aria-disabled="true" title="Temporarily disabled" className={`${BASE} cursor-not-allowed text-gray-500`}>
              <Icon className="h-4 w-4" />
              {label}
              <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">Off</span>
            </span>
          );
        }
        const active = pathname.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined} className={tab(active)}>
            <Icon className="h-4 w-4" />
            {label}
          </Link>
        );
      })}
      <Link
        href="/admin/notifications"
        aria-label={`Notifications${alertCount ? `, ${alertCount} need attention` : ""}`}
        aria-current={pathname.startsWith("/admin/notifications") ? "page" : undefined}
        className={tab(pathname.startsWith("/admin/notifications"))}
      >
        <span className="relative">
          <BellIcon className="h-4 w-4" />
          {alertCount > 0 && <span aria-hidden="true" className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white" />}
        </span>
        Notifications
        {alertCount > 0 && <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white">{alertCount > 99 ? "99+" : alertCount}</span>}
      </Link>
    </nav>
  );
}
