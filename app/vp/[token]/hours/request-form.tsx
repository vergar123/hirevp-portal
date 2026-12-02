"use client";

import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENT_MB, MAX_ATTACHMENTS_TOTAL_BYTES, MAX_ATTACHMENTS_TOTAL_MB } from "@/lib/upload-limits";
import { startTransition, useActionState, useRef, useState } from "react";
import { DatePicker } from "../../../_components/date-picker";
import { InfoIcon, UploadIcon } from "../../../admin/(protected)/icons";
import { requestLeaveAction, type Result } from "../actions";

type LeaveType = { id: string; name: string; description: string | null; uses_credits?: boolean; pay_kind?: string };

export function RequestLeaveForm({ token, types, minDate }: { token: string; types: LeaveType[]; minDate: string }) {
  const [state, action, pending] = useActionState<Result, FormData>(requestLeaveAction.bind(null, token), { error: null });
  const [typeId, setTypeId] = useState(types[0]?.id ?? "");
  // Everything typed is kept in state: after a server error (say, a bad attachment) the VP must not lose it
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [note, setNote] = useState("");
  const [half, setHalf] = useState(false);
  const [dateError, setDateError] = useState<string | null>(null);
  const [endTouched, setEndTouched] = useState(false);
  // Most time off is one day: choosing the start date fills the end date with the same day.
  // The end date stays pickable for a longer leave, and is kept if the VP already chose a later one.
  function onStart(v: string) {
    setStart(v);
    if (!endTouched || end < v) setEnd(v);
  }
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const selected = types.find((t) => t.id === typeId);

  function pick(list: FileList | null) {
    const next = Array.from(list ?? []);
    setFileError(null);
    if (next.length > 5) return setFileError("You can attach up to 5 files.");
    const big = next.find((f) => f.size > MAX_ATTACHMENT_BYTES);
    if (big) return setFileError(`"${big.name}" is larger than ${MAX_ATTACHMENT_MB} MB.`);
    if (next.reduce((n, f) => n + f.size, 0) > MAX_ATTACHMENTS_TOTAL_BYTES) return setFileError(`The files are too big together (${MAX_ATTACHMENTS_TOTAL_MB} MB at most in total).`);
    setFiles(next);
  }

  const field = "w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-200";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault(); // not a form "action": React would wipe every field after a failed submit
        if (!start || !end) { setDateError("Pick a start date and an end date."); return; }
        setDateError(null);
        const data = new FormData();
        data.set("type", typeId);
        data.set("start", start);
        data.set("end", end);
        data.set("note", note);
        if (half && start && start === end) data.set("half", "1");
        files.forEach((f) => data.append("files", f));
        startTransition(() => action(data));
      }}
      className="space-y-5"
    >
      <div>
        <label htmlFor="type" className="mb-1.5 block text-sm font-medium">Type of time off</label>
        <select id="type" name="type" value={typeId} onChange={(e) => setTypeId(e.target.value)} className={field}>
          {types.map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </select>
        {selected?.description && (
          <p className="mt-2 flex items-start gap-2 rounded-xl bg-slate-100 px-3 py-2 text-sm text-gray-600">
            <InfoIcon className="mt-0.5 h-4 w-4 shrink-0" />
            {selected.description}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="start" className="mb-1.5 block text-sm font-medium">Start date</label>
          <DatePicker id="start" value={start} min={minDate} onChange={onStart} />
        </div>
        <div>
          <label htmlFor="end" className="mb-1.5 block text-sm font-medium">End date</label>
          <DatePicker id="end" value={end} min={start || minDate} onChange={(v) => { setEnd(v); setEndTouched(true); }} />
        </div>
      </div>

      {start !== "" && start === end && (
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
          <input type="checkbox" checked={half} onChange={(e) => setHalf(e.target.checked)} className="mt-0.5 h-4 w-4 cursor-pointer accent-blue-600" />
          <span>
            <span className="font-medium">Half day (0.5)</span>
            <span className="block text-xs text-gray-500">Any 4 hours of the day. You still work the other 4 hours.</span>
          </span>
        </label>
      )}

      <div>
        <label htmlFor="note" className="mb-1.5 block text-sm font-medium">Notes</label>
        <textarea id="note" name="note" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add any additional notes about your time off request..." className={field} />
      </div>

      <div>
        <div className="mb-1.5 text-sm font-medium">Attachments <span className="font-normal text-gray-500">(Optional)</span></div>
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="flex w-full cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed border-slate-300 px-4 py-6 text-center text-sm text-gray-600 transition hover:border-blue-400 hover:bg-blue-50"
        >
          <UploadIcon className="h-6 w-6 text-gray-400" />
          Click to browse. Max 5 files, {MAX_ATTACHMENTS_TOTAL_MB} MB in total.
          <span className="text-xs text-gray-400">Images, PDF, DOC, DOCX</span>
        </button>
        <input
          ref={input}
          name="files"
          type="file"
          multiple
          accept=".jpg,.jpeg,.png,.webp,.pdf,.doc,.docx"
          onChange={(e) => pick(e.target.files)}
          className="hidden"
        />
        {files.length > 0 && (
          <ul className="mt-2 space-y-1 text-sm text-gray-600">
            {files.map((f) => (
              <li key={f.name + f.size} className="truncate">{f.name}</li>
            ))}
          </ul>
        )}
        {fileError && <p role="alert" className="mt-2 text-sm text-red-600">{fileError}</p>}
      </div>

      {dateError && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{dateError}</p>}
      {state.error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}

      <button
        type="submit"
        disabled={pending || Boolean(fileError)}
        className="w-full cursor-pointer rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-300"
      >
        {pending ? "Sending..." : "Submit"}
      </button>
    </form>
  );
}
