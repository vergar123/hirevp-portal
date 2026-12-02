"use client";

import Link from "next/link";
import { Fragment, createContext, useCallback, useContext, useMemo, useState, type ComponentProps, type ReactNode } from "react";

/* ==========================================================================
   Instant search for the admin lists.
   The server sends ALL rows of a list once (a few dozen small rows), and the browser filters and pages them while you
   type: no round trip to the server per key, so it is instant even when the server is far away.
   The search text and page are kept in the address bar with history.replaceState (so a refresh keeps them).
   ========================================================================== */

type Ctx = { q: string; setQ: (v: string) => void; page: number; setPage: (n: number) => void };
const SearchCtx = createContext<Ctx | null>(null);
const useSearch = () => {
  const c = useContext(SearchCtx);
  if (!c) throw new Error("Instant search components must be inside <InstantSearch>");
  return c;
};

function writeUrl(q: string, page: number) {
  try {
    const url = new URL(window.location.href);
    if (q) url.searchParams.set("q", q);
    else url.searchParams.delete("q");
    if (page > 1) url.searchParams.set("page", String(page));
    else url.searchParams.delete("page");
    window.history.replaceState(window.history.state, "", url);
  } catch {
    /* the address bar is only a convenience */
  }
}

export function InstantSearch({ initialQ, initialPage, children }: { initialQ: string; initialPage: number; children: ReactNode }) {
  const [q, setQState] = useState(initialQ);
  const [page, setPageState] = useState(initialPage);
  const setQ = useCallback((v: string) => {
    setQState(v);
    setPageState(1); // a new search starts at page 1
    writeUrl(v.trim(), 1);
  }, []);
  const setPage = useCallback((n: number) => {
    setPageState(n);
    writeUrl(q.trim(), n);
  }, [q]);
  const value = useMemo(() => ({ q, setQ, page, setPage }), [q, setQ, page, setPage]);
  return <SearchCtx.Provider value={value}>{children}</SearchCtx.Provider>;
}

export function SearchBox({ placeholder, ariaLabel, className = "w-64" }: { placeholder: string; ariaLabel: string; className?: string }) {
  const { q, setQ } = useSearch();
  return (
    <div role="search" className={`relative ${className}`}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value.slice(0, 100))}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoComplete="off"
        className="w-full rounded-lg border border-blue-200 bg-white py-2 pl-9 pr-9 text-sm outline-none transition focus:ring-2 focus:ring-blue-500 [&::-webkit-search-cancel-button]:hidden"
      />
      {q && (
        <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded p-1 text-gray-500 transition hover:bg-slate-100 hover:text-gray-800">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-3.5 w-3.5"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      )}
    </div>
  );
}

// A normal link (sort, filter) that keeps what is typed in the search box
export function QLink({ href, ...rest }: ComponentProps<typeof Link> & { href: string }) {
  const { q } = useSearch();
  const text = q.trim();
  let to = href;
  if (text) {
    const [path, qs = ""] = href.split("?");
    const params = new URLSearchParams(qs);
    params.set("q", text);
    to = `${path}?${params.toString()}`;
  }
  return <Link {...rest} href={to} />;
}

export type ListItem = { key: string; text: string; node: ReactNode };

export function ListBody({
  items,
  pageSize,
  header,
  noItemsText,
  noMatchText,
  emptyExtra,
  noun,
  pagerClassName,
}: {
  items: ListItem[];
  pageSize: number;
  header?: ReactNode;
  noItemsText: string; // nothing to list at all
  noMatchText: string; // the search (or filter) matches nothing
  emptyExtra?: ReactNode; // e.g. a "Clear filters" link

  noun?: string;
  pagerClassName: string;
}) {
  const { q, setQ, page, setPage } = useSearch();
  const needle = q.trim().toLowerCase();
  const filtered = useMemo(() => (needle ? items.filter((i) => i.text.includes(needle)) : items), [items, needle]);
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, page), totalPages);
  const from = (current - 1) * pageSize;
  const rows = filtered.slice(from, from + pageSize);

  if (total === 0) {
    const none = items.length === 0 && !emptyExtra;
    return (
      <p className="text-sm text-gray-600">
        {none ? noItemsText : noMatchText}{" "}
        {needle !== "" && <button type="button" onClick={() => setQ("")} className="cursor-pointer text-blue-700 underline">Clear search</button>}
        {emptyExtra}
      </p>
    );
  }
  return (
    <div className="space-y-2">
      {header}
      {rows.map((r) => <Fragment key={r.key}>{r.node}</Fragment>)}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-2 text-sm text-gray-600">
        <span aria-live="polite">Showing {from + 1}-{from + rows.length} of {total}{noun ? ` ${noun}` : ""}</span>
        <div className="flex gap-2">
          {current > 1 && <button type="button" onClick={() => setPage(current - 1)} className={`${pagerClassName} cursor-pointer`}>Previous</button>}
          {current < totalPages && <button type="button" onClick={() => setPage(current + 1)} className={`${pagerClassName} cursor-pointer`}>Next</button>}
        </div>
      </div>
    </div>
  );
}
