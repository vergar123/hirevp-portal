"use client";

import { useState, useTransition } from "react";
import { cancelLeaveAction } from "../actions";

export function CancelLeaveButton({ token, requestId }: { token: string; requestId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!confirm("Cancel this time off request?")) return;
          start(async () => setError((await cancelLeaveAction(token, requestId)).error));
        }}
        className="cursor-pointer text-xs font-medium text-red-600 underline-offset-2 hover:underline disabled:opacity-50 opacity-0 transition focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
      >
        {pending ? "Cancelling..." : "Cancel request"}
      </button>
      {error && <span role="alert" className="ml-2 text-xs text-red-600">{error}</span>}
    </span>
  );
}
