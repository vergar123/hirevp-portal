"use client";

import { useState, useTransition } from "react";
import { decideLeaveAction } from "./actions";

// payByClient = Birthday leave: Paid or Unpaid must be chosen to approve
export function DecideForm({ requestId, payByClient = false }: { requestId: string; payByClient?: boolean }) {
  const [note, setNote] = useState("");
  const [pay, setPay] = useState<"" | "paid" | "unpaid">("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const decide = (approve: boolean) => {
    setError(null);
    if (approve && payByClient && !pay) return setError("Choose Paid or Unpaid first.");
    start(async () => setError((await decideLeaveAction(requestId, approve, note, approve && payByClient ? pay : null)).error));
  };
  return (
    <div className="space-y-2">
      {payByClient && (
        <select value={pay} onChange={(e) => setPay(e.target.value as "" | "paid" | "unpaid")} aria-label="Paid or unpaid (birthday leave)" className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-blue-500">
          <option value="">Birthday: Paid or Unpaid?</option>
          <option value="paid">Paid (PTO)</option>
          <option value="unpaid">Unpaid (UTO)</option>
        </select>
      )}
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={1000}
        placeholder="Note to the VP (optional)"
        aria-label="Note to the VP"
        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-blue-500"
      />
      <div className="flex gap-2">
        <button type="button" disabled={pending} onClick={() => decide(true)} className="cursor-pointer rounded-lg bg-green-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-green-700 disabled:opacity-60">Approve</button>
        <button type="button" disabled={pending} onClick={() => decide(false)} className="cursor-pointer rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-60">Deny</button>
      </div>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
