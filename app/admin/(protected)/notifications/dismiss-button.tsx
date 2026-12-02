"use client";

import { useState, useTransition } from "react";
import { XIcon } from "../icons";
import { dismissAlertAction } from "./actions";

// The X on a notification: it stays in the Notifications list (light gray) but stops counting and stops showing as a banner.
export function DismissButton({ alertKey, className = "" }: { alertKey: string; className?: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <button
      type="button"
      aria-label="Dismiss notification"
      title={error ?? "Dismiss"}
      disabled={pending}
      onClick={() => start(async () => { const r = await dismissAlertAction(alertKey); setError(r.error); })}
      className={`ml-auto inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition hover:bg-black/10 disabled:opacity-50 ${error ? "ring-2 ring-red-500" : ""} ${className}`}
    >
      <XIcon className="h-4 w-4" />
    </button>
  );
}
