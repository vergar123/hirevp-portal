"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

// A search box that searches while you type (no Search button): after a short pause it updates the URL's ?q=, and the
// server page re-renders with the results. `keep` carries the other filters of the page (sort, kind...) along.
export function LiveSearch({
  path,
  defaultValue,
  placeholder,
  ariaLabel,
  keep = {},
  className = "w-64",
}: {
  path: string;
  defaultValue: string;
  placeholder: string;
  ariaLabel: string;
  keep?: Record<string, string>;
  className?: string;
}) {
  const router = useRouter();
  const [value, setValue] = useState(defaultValue);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepKey = JSON.stringify(keep);

  const go = (text: string) => {
    const params = new URLSearchParams(JSON.parse(keepKey) as Record<string, string>);
    const q = text.trim().slice(0, 100);
    if (q) params.set("q", q); // a new search always starts again at page 1
    const qs = params.toString();
    start(() => router.replace(qs ? `${path}?${qs}` : path, { scroll: false }));
  };

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const change = (text: string) => {
    setValue(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => go(text), 250);
  };

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault(); // Enter searches right away
        if (timer.current) clearTimeout(timer.current);
        go(value);
      }}
      className={`relative ${className}`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        type="search"
        value={value}
        onChange={(e) => change(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoComplete="off"
        className="w-full rounded-lg border border-blue-200 bg-white py-2 pl-9 pr-9 text-sm outline-none transition focus:ring-2 focus:ring-blue-500 [&::-webkit-search-cancel-button]:hidden"
      />
      {pending ? (
        <span aria-hidden="true" className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin rounded-full border-2 border-blue-200 border-t-blue-600" />
      ) : (
        value && (
          <button type="button" aria-label="Clear search" onClick={() => { setValue(""); if (timer.current) clearTimeout(timer.current); go(""); }} className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded p-1 text-gray-500 transition hover:bg-slate-100 hover:text-gray-800">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-3.5 w-3.5"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        )
      )}
    </form>
  );
}
