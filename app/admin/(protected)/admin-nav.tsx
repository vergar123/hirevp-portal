"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// `ready: false` tabs are shown greyed out so the client can see the planned
// structure without landing on a 404. Flip to true as each page gets built.
const NAV = [
  { href: "/admin/vps", label: "Virtual Professionals", ready: true },
  { href: "/admin/clients", label: "Clients", ready: true },
  { href: "/admin/time-off", label: "Time off", ready: true },
  { href: "/admin/export", label: "Export", ready: true },
  { href: "/admin/admins", label: "Admins", ready: true },
];

export function AdminNav() {
  const pathname = usePathname();

  return (
    <nav className="flex items-center gap-1 text-sm">
      {NAV.map((item) => {
        if (!item.ready) {
          return (
            <span
              key={item.href}
              aria-disabled="true"
              title="Coming soon"
              className="flex cursor-not-allowed items-center gap-2 rounded-lg px-4 py-2 font-medium text-gray-400"
            >
              {item.label}
              <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] uppercase tracking-wide">
                Soon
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
    </nav>
  );
}
