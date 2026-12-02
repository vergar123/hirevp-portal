"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/app/_components/confirm-dialog";
import { addCreditsAction, resetCreditsAction } from "../../time-off/actions";

const BTN = "inline-flex cursor-pointer items-center justify-center rounded-lg border px-4 py-2 text-sm font-medium transition";

// "Add credits" (a number of days + a reason, written to the VP's permanent credit ledger)
function AddCredits({ vpId }: { vpId: string }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [days, setDays] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = () => {
    setError(null);
    const n = Number(days);
    start(async () => {
      const r = await addCreditsAction(vpId, n, reason);
      if (r.error) return setError(r.error);
      ref.current?.close();
      setDays("");
      setReason("");
      router.refresh();
    });
  };

  return (
    <>
      <button type="button" onClick={() => { setError(null); ref.current?.showModal(); }} className={`${BTN} border-blue-600 bg-blue-600 text-white hover:bg-blue-700`}>
        Add credits
      </button>
      <dialog ref={ref} aria-labelledby={titleId} onCancel={(e) => { if (pending) e.preventDefault(); }} className="m-auto w-full max-w-md rounded-2xl p-0 shadow-xl backdrop:bg-black/50">
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="space-y-4 p-6">
          <h2 id={titleId} className="text-lg font-semibold">Add time-off credits</h2>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-gray-700">Days to add</span>
            <input type="number" step={1} min={-366} max={366} required value={days} onChange={(e) => setDays(e.target.value)} aria-label="Days to add" className="w-full rounded-lg bg-slate-100 px-3 py-2.5 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-blue-500" />
            <span className="mt-1 block text-xs text-gray-500">Use a minus sign (for example -2) to take credits away.</span>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-gray-700">Reason (optional)</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. 3 months reached" aria-label="Reason" className="w-full rounded-lg bg-slate-100 px-3 py-2.5 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-blue-500" />
          </label>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={pending} onClick={() => ref.current?.close()} className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-slate-50 disabled:opacity-60">Cancel</button>
            <button type="submit" disabled={pending || !days} className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">{pending ? "Saving..." : "Add credits"}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}

export function CreditControls({ vpId, vpName, total, used }: { vpId: string; vpName: string; total: number; used: number }) {
  return (
    <div className="flex flex-wrap gap-2">
      <AddCredits vpId={vpId} />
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
