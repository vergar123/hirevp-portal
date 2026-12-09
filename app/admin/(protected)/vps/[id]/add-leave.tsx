"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DatePicker } from "@/app/_components/date-picker";
import type { LeaveTypeOption } from "@/lib/data";
import { fileLeaveForVpAction } from "../../time-off/actions";

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const FIELD = "w-full rounded-lg bg-slate-100 px-3 py-2.5 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-blue-500";

// "Add time off": the admin files a leave for the VP. It waits for approval (the note says FILED by ADMIN) unless "Approve right away" is ticked.
export function AddLeave({ vpId, vpName, types }: { vpId: string; vpName: string; types: LeaveTypeOption[] }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [typeId, setTypeId] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [endTouched, setEndTouched] = useState(false);
  const [half, setHalf] = useState(false);
  const [pay, setPay] = useState<"paid" | "unpaid" | "">("");
  const [note, setNote] = useState("");
  const [approveNow, setApproveNow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start_] = useTransition();

  const type = types.find((t) => t.id === typeId);
  const choosePay = type?.pay_kind === "client_choice";

  function open() {
    const t = todayKey();
    setTypeId(""); setStart(t); setEnd(t); setEndTouched(false); setHalf(false); setPay(""); setNote(""); setApproveNow(false); setError(null);
    ref.current?.showModal();
  }
  function onStart(v: string) {
    setStart(v);
    if (!endTouched || end < v) setEnd(v); // one day is the usual case; the end date can still be moved
  }
  function submit() {
    setError(null);
    if (!type) return setError("Choose the type of time off.");
    if (!start || !end) return setError("Pick a start date and an end date.");
    if (choosePay && !pay) return setError("Choose Paid or Unpaid for this type.");
    start_(async () => {
      const r = await fileLeaveForVpAction({ vpId, typeId, start, end, half: half && start === end, payKind: choosePay ? pay || null : null, note, approveNow });
      if (r.error) return setError(r.error);
      ref.current?.close();
      router.refresh();
    });
  }

  return (
    <>
      <button type="button" onClick={open} className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-blue-600 bg-white px-4 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-600 hover:text-white">
        Add time off
      </button>
      <dialog ref={ref} aria-labelledby={titleId} onCancel={(e) => { if (pending) e.preventDefault(); }} className="m-auto w-full max-w-md overflow-visible rounded-2xl p-0 shadow-xl backdrop:bg-black/50">
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="space-y-4 p-6">
          <div>
            <h2 id={titleId} className="text-lg font-semibold">Add time off for {vpName}</h2>
            <p className="text-xs text-gray-500">It is filed as <b>Pending</b> so you can approve it yourself afterwards. The note says <b>FILED by ADMIN</b>.</p>
          </div>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-gray-700">Type of time off</span>
            <select value={typeId} onChange={(e) => setTypeId(e.target.value)} className={FIELD} aria-label="Type of time off">
              <option value="" disabled>Choose a type</option>
              {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            {type && <span className="mt-1 block text-xs text-gray-500">{type.counts_against_balance ? "Counts against the credits." : "Does not use credits."}</span>}
          </label>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="al-start" className="mb-1 block text-sm font-medium text-gray-700">Start date</label>
              <DatePicker id="al-start" value={start} onChange={onStart} />
            </div>
            <div>
              <label htmlFor="al-end" className="mb-1 block text-sm font-medium text-gray-700">End date</label>
              <DatePicker id="al-end" value={end} min={start || undefined} onChange={(v) => { setEnd(v); setEndTouched(true); }} />
            </div>
          </div>
          {start !== "" && start === end && (
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input type="checkbox" checked={half} onChange={(e) => setHalf(e.target.checked)} className="mt-0.5 h-4 w-4 cursor-pointer accent-blue-600" />
              <span><span className="font-medium">Half day (0.5)</span><span className="block text-xs text-gray-500">Any 4 hours of the day.</span></span>
            </label>
          )}
          {choosePay && (
            <fieldset className="text-sm">
              <legend className="mb-1 font-medium text-gray-700">Paid or Unpaid?</legend>
              <div className="flex gap-4">
                {(["paid", "unpaid"] as const).map((p) => (
                  <label key={p} className="flex cursor-pointer items-center gap-2">
                    <input type="radio" name="al-pay" checked={pay === p} onChange={() => setPay(p)} className="h-4 w-4 accent-blue-600" />
                    {p === "paid" ? "Paid (PTO)" : "Unpaid (UTO)"}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-gray-700">Note (optional)</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={900} placeholder="e.g. told us on Slack" aria-label="Note" className={FIELD} />
          </label>
          <label className="flex cursor-pointer items-start gap-3 text-sm">
            <input type="checkbox" checked={approveNow} onChange={(e) => setApproveNow(e.target.checked)} className="mt-0.5 h-4 w-4 cursor-pointer accent-blue-600" />
            <span><span className="font-medium">Approve right away</span><span className="block text-xs text-gray-500">Skip the manual approval (for example, time off that already happened).</span></span>
          </label>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={pending} onClick={() => ref.current?.close()} className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-slate-50 disabled:opacity-60">Cancel</button>
            <button type="submit" disabled={pending} className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">{pending ? "Saving..." : "Add time off"}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
