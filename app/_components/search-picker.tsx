"use client";

import { useMemo, useState } from "react";
import { XIcon } from "../admin/(protected)/icons";

export type PickerOption = { id: string; label: string };

// "Jose" finds "José": compare without accents and capitals
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// A search box on top, a scrollable list below, and the people/clients already picked shown as chips
// (so they stay visible even when the search hides them).
export function SearchPicker({
  options,
  selected,
  onChange,
  noun,
}: {
  options: PickerOption[];
  selected: string[];
  onChange: (ids: string[]) => void;
  noun: string; // "clients" or "VPs", for the placeholder and messages
}) {
  const [query, setQuery] = useState("");
  const byId = useMemo(() => new Map(options.map((o) => [o.id, o])), [options]);
  const needle = plain(query.trim());
  const shown = useMemo(() => (needle ? options.filter((o) => plain(o.label).includes(needle)) : options), [options, needle]);
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  return (
    <div className="space-y-3">
      {selected.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={`Selected ${noun}`}>
          {selected.map((id) => {
            const label = byId.get(id)?.label ?? "Unknown";
            return (
              <li key={id} className="flex items-center gap-1 rounded-full bg-blue-50 py-1 pl-3 pr-1 text-sm text-blue-800">
                <span className="max-w-56 truncate">{label}</span>
                <button type="button" aria-label={`Remove ${label}`} onClick={() => toggle(id)} className="cursor-pointer rounded-full p-1 text-blue-600 transition hover:bg-blue-100 hover:text-red-600">
                  <XIcon className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={`Search ${noun}...`}
        aria-label={`Search ${noun}`}
        autoComplete="off"
        // Enter inside the search box must not submit the whole form
        onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
        className="w-full rounded-lg bg-slate-100 px-3 py-2.5 text-sm outline-none transition focus:bg-white focus:ring-2 focus:ring-blue-500"
      />

      <div className="text-xs text-gray-500" aria-live="polite">
        {selected.length} selected{needle ? ` · ${shown.length} of ${options.length} match` : ` · ${options.length} total`}
      </div>

      <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200" role="listbox" aria-multiselectable="true" aria-label={`Choose ${noun}`}>
        {shown.length === 0 ? (
          <li className="px-3 py-4 text-center text-sm text-gray-500">{options.length === 0 ? `No ${noun} yet.` : `No ${noun} match "${query.trim()}".`}</li>
        ) : (
          shown.map((o) => (
            <li key={o.id}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm transition hover:bg-blue-50">
                <input type="checkbox" checked={selected.includes(o.id)} onChange={() => toggle(o.id)} className="h-4 w-4 accent-blue-600" />
                <span className="truncate">{o.label}</span>
              </label>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}
