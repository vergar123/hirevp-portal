"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/app/_components/confirm-dialog";
import { addCreditsAction, resetCreditsAction } from "../../time-off/actions";

const BTN = "inline-flex cursor-pointer items-center justify-center rounded-lg border px-4 py-2 text-sm font-medium transition";

// "Update credits": the admin types the NEW total; the difference is written to the permanent credit ledger (with the reason)
function UpdateCredits({ vpId, total }: { vpId: string; total: number }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [value, setValue] = useState(String(total));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const next = Number(value);
  const valid = value.trim() !== "" && Number.isFinite(next) && (next * 2) % 1 === 0 && next >= 0 && next <= 366;
  const diff = valid ? next - total : 0;

  const submit = () => {
    setError(null);
    if (!valid) return setError("Enter days from 0 to 366 (steps of 0.5, e.g. 9.5).");
    if (diff === 0) return setError("The total is the same. Change the number first.");
    start(async () => {
      const r = await addCreditsAction(vpId, diff, reason);
      if (r.error) return setError(r.error);
      ref.current?.close();
      setReason("");
      router.refresh();
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={() => { setError(null); setValue(String(total)); ref.current?.showModal(); }}
        className={`${BTN} border-blue-600 bg-blue-600 text-white hover:bg-blue-700`}
      >
        Update credits
      </button>
      <dialog ref={ref} aria-labelledby={titleId} onCancel={(e) => { if (pending) e.preventDefault(); }} className="m-auto w-full max-w-md rounded-2xl p-0 shadow-xl backdrop:bg-black/50">
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="space-y-4 p-6">
          <h2 id={titleId} className="text-lg font-semibold">Update time-off credits</h2>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-gray-700">Total credits (current period)</span>
            <input type="number" step={0.5} min={0} max={366} required value={value} onChange={(e) => setValue(e.target.value)} aria-label="Total credits" className="w-full rounded-lg bg-slate-100 px-3 py-2.5 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-blue-500" />
            <span className="mt-1 block text-xs text-gray-500" aria-live="polite">
              Now: <b>{total}</b>
              {valid && diff !== 0 && <> &rarr; <b>{next}</b> ({diff > 0 ? "+" : ""}{diff} day{Math.abs(diff) === 1 ? "" : "s"})</>}
              . The change is saved in the credits history. To start a new period use Reset.
            </span>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-gray-700">Reason (optional)</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. 3 months reached" aria-label="Reason" className="w-full rounded-lg bg-slate-100 px-3 py-2.5 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-blue-500" />
          </label>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={pending} onClick={() => ref.current?.close()} className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-slate-50 disabled:opacity-60">Cancel</button>
            <button type="submit" disabled={pending || !valid || diff === 0} className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">{pending ? "Saving..." : "Save"}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}

export function CreditControls({ vpId, vpName, total, used }: { vpId: string; vpName: string; total: number; used: number }) {
  return (
    <div className="flex flex-wrap gap-2">
      <UpdateCredits vpId={vpId} total={total} />
      <ConfirmDialog
        buttonLabel="Reset"
        buttonClassName={`${BTN} border-orange-500 bg-white text-orange-700 hover:bg-orange-50`}
        title={`Reset ${vpName}'s time off?`}
        message={
          <>
            This closes the current period (<b>{total}</b> credits, <b>{used}</b> used) and starts a new one with <b>0</b> credits.
            The old period stays in the credits history, nothing is lost. You can add the new credits right after.
          </>
        }
        confirmLabel="Yes, reset"
        danger
        noteLabel="Note (optional)"
        onConfirm={(note) => resetCreditsAction(vpId, note)}
      />
    </div>
  );
}
