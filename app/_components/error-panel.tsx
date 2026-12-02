"use client";

import { useEffect } from "react";

// Shown when a page breaks while it renders. People get a plain message and a "Try again" button;
// the technical detail stays in the server log (the digest below is how to find that log line).
export function ErrorPanel({ error, retry, title = "Something went wrong", help }: { error: Error & { digest?: string }; retry: () => void; title?: string; help?: string }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div role="alert" className="mx-auto my-10 max-w-lg rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="mt-1">{help ?? "The page could not be loaded. Check your internet connection and try again."}</p>
      {error.digest && <p className="mt-2 text-xs text-red-700">Reference: {error.digest}</p>}
      <button type="button" onClick={() => retry()} className="mt-4 cursor-pointer rounded-lg bg-red-600 px-4 py-2 font-medium text-white transition hover:bg-red-700">Try again</button>
    </div>
  );
}
