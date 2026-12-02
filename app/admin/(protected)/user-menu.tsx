"use client";

import { useEffect, useRef, useState } from "react";
import { LogoutIcon } from "./icons";

// Who is signed in: a round avatar with their initials; the name, role and Sign out open from it, so a long name is never cut off.
export function UserMenu({ name, roleLabel, signOut }: { name: string; roleLabel: string; signOut: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const initials = name.split(/[\s-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "A";

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex cursor-pointer items-center gap-2 rounded-full py-1 pl-1 pr-3 transition hover:bg-slate-100"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 text-sm font-semibold text-white">{initials}</span>
        <span className="hidden max-w-36 text-left leading-tight xl:block">
          <span className="block truncate text-sm font-medium text-gray-900">{name}</span>
          <span className="block text-[11px] text-gray-600">{roleLabel}</span>
        </span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-40 mt-2 w-64 overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-slate-200">
          <div className="border-b border-slate-100 px-4 py-3">
            <div className="break-words text-sm font-semibold text-gray-900">{name}</div>
            <div className="mt-1 inline-block rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">{roleLabel}</div>
          </div>
          <form action={signOut}>
            <button type="submit" role="menuitem" className="flex w-full cursor-pointer items-center gap-2 px-4 py-3 text-sm text-gray-700 transition hover:bg-red-50 hover:text-red-700">
              <LogoutIcon className="h-4 w-4" /> Sign out
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
