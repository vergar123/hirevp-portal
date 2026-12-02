"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setAllowanceAction } from "./actions";

export function AllowanceForm({ vpId, year, total, closeHref }: { vpId: string; year: number; total: number; closeHref: string }) {
  const router = useRouter();
  const [value, setValue] = useState(String(total));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await setAllowanceAction(vpId, year, Number(value));
          if (r.error) setError(r.error);
          else router.replace(closeHref);
        });
      }}
      className="space-y-4"
    >
      <label className="block text-sm">
        <span className="mb-1 block font-medium text-gray-700">Time off credits (current period)</span>
        <input type="number" min={0} max={366} step={1} required value={value} onChange={(e) => setValue(e.target.value)} aria-label="Time off credits" className="w-full rounded-lg bg-slate-100 px-3 py-3 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-blue-500" />
        <span className="mt-1 block text-xs text-gray-500">This is the VP&apos;s total for the current period. The difference is saved in the credits history. To start a new period use Reset.</span>
      </label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button type="submit" disabled={pending} className="w-full cursor-pointer rounded-lg bg-blue-600 py-3 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-60">{pending ? "Saving..." : "Save"}</button>
    </form>
  );
}
