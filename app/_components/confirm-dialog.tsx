"use client";

import { useId, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";

// A button that opens a confirmation popup (used for Reset, Delete, Archive...). Nothing happens until "Confirm" is pressed.
export function ConfirmDialog({
  buttonLabel,
  buttonClassName,
  buttonTitle,
  title,
  message,
  confirmLabel,
  danger = false,
  noteLabel,
  noteRequired = false,
  afterHref,
  onConfirm,
}: {
  buttonLabel: ReactNode;
  buttonClassName: string;
  buttonTitle?: string; // tooltip + screen-reader name for an icon-only button
  title: string;
  message: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  noteLabel?: string; // when set, the popup asks for a short note and passes it to onConfirm
  noteRequired?: boolean;
  afterHref?: string; // go here after confirming (instead of refreshing the page)
  onConfirm: (note: string) => Promise<{ error: string | null }>;
}) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const close = () => ref.current?.close();
  const confirm = () => {
    setError(null);
    start(async () => {
      try {
        const r = await onConfirm(note.trim());
        if (r.error) return setError(r.error);
        close();
        setNote("");
        if (afterHref) router.replace(afterHref);
        else router.refresh();
      } catch {
        setError("Could not reach the server. Check your connection and try again.");
      }
    });
  };

  return (
    <>
      <button type="button" title={buttonTitle} aria-label={buttonTitle} onClick={() => { setError(null); ref.current?.showModal(); }} className={buttonClassName}>
        {buttonLabel}
      </button>
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        onCancel={(e) => { if (pending) e.preventDefault(); }}
        className="m-auto w-full max-w-md rounded-2xl p-0 shadow-xl backdrop:bg-black/50"
      >
        <div className="space-y-4 p-6">
          <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
          <div className="text-sm text-gray-700">{message}</div>
          {noteLabel && (
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-gray-700">{noteLabel}{noteRequired ? " *" : ""}</span>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
                aria-label={noteLabel}
                className="w-full rounded-lg bg-slate-100 px-3 py-2.5 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-blue-500"
              />
            </label>
          )}
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={pending} onClick={close} className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-slate-50 disabled:opacity-60">
              Cancel
            </button>
            <button
              type="button"
              disabled={pending || (noteRequired && !note.trim())}
              onClick={confirm}
              className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-medium text-white transition disabled:cursor-not-allowed disabled:opacity-60 ${danger ? "bg-red-600 hover:bg-red-700" : "bg-blue-600 hover:bg-blue-700"}`}
            >
              {pending ? "Please wait..." : confirmLabel}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
