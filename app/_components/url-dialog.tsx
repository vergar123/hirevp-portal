"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { XIcon } from "../admin/(protected)/icons";

// A modal window whose open/closed state lives in the URL (so the server decides what to show).
export function UrlDialog({
  open,
  closeHref,
  title,
  children,
  maxWidth = "max-w-lg",
}: {
  open: boolean;
  closeHref: string;
  title: string;
  children: ReactNode;
  maxWidth?: string;
}) {
  const router = useRouter();
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={() => {
        if (open) router.replace(closeHref); // Esc key
      }}
      className={`m-auto w-full ${maxWidth} rounded-2xl p-0 shadow-xl backdrop:bg-black/50`}
    >
      {open && (
        <div className="p-6">
          <div className="mb-4 flex items-start justify-between">
            <h2 id={titleId} className="text-lg font-semibold">
              {title}
            </h2>
            <button
              type="button"
              aria-label="Close"
              onClick={() => router.replace(closeHref)}
              className="cursor-pointer rounded-lg p-1 text-gray-500 transition hover:bg-gray-100 hover:text-gray-800"
            >
              <XIcon className="h-5 w-5" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
