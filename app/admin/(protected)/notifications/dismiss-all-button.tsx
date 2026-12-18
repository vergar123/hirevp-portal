"use client";

import { useState, useTransition } from "react";
import { dismissAllAlertsAction } from "./actions";

// One click instead of pressing X on every notification: they all turn light gray and stop counting.
export function DismissAllButton({ count }: { count: number }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-3">
      {error && <span role="alert" className="text-xs text-red-700">{error}</span>}
      <button
        type="button"
        disabled={pending}
        onClick={() => start(async () => { const r = await dismissAllAlertsAction(); setError(r.error); })}
        className="cursor-pointer rounded-lg border border-blue-600 bg-white px-4 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pending ? "Marking..." : `Mark all as read (${count})`}
      </button>
    </div>
  );
}
