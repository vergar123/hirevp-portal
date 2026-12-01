"use client";

import { useState, useTransition } from "react";
import { CheckIcon, CopyIcon, ExternalLinkIcon } from "./icons";

type Result = { error: string | null };

// View / copy a private dashboard link, and replace or disable it. Used for VP links and client links:
// the two wrappers only choose the wording and which server actions to call.
export function LinkControlsBase({
  url,
  create,
  revoke,
  texts,
}: {
  url: string | null;
  create: () => Promise<Result>;
  revoke: () => Promise<Result>;
  texts: { viewTitle: string; createLabel: string; replaceConfirm: string; disableConfirm: string };
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<"idle" | "ok" | "failed">("idle");

  const act = (work: () => Promise<Result>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setError(null);
    start(async () => setError((await work()).error));
  };

  async function copy() {
    try {
      await navigator.clipboard.writeText(url ?? "");
      setCopied("ok");
    } catch {
      setCopied("failed");
    }
    setTimeout(() => setCopied("idle"), 1800);
  }

  const base = "inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium transition";

  return (
    <div className="space-y-2">
      <div className="flex">
        {url ? (
          <a href={url} target="_blank" rel="noopener noreferrer" title={texts.viewTitle} className={`${base} flex-1 rounded-l-lg bg-blue-600 text-white hover:bg-blue-700`}>
            View dashboard <ExternalLinkIcon className="h-4 w-4" />
          </a>
        ) : (
          <button type="button" disabled={pending} onClick={() => act(create)} className={`${base} flex-1 cursor-pointer rounded-l-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60`}>
            {pending ? "Creating..." : texts.createLabel}
          </button>
        )}
        <button
          type="button"
          disabled={!url}
          onClick={copy}
          aria-label="Copy dashboard link"
          title={url ? "Copy the dashboard link" : "Create the link first"}
          className="inline-flex min-w-11 cursor-pointer items-center justify-center rounded-r-lg border border-blue-600 bg-white px-3 text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {copied === "ok" ? <span className="flex items-center gap-1 text-xs font-medium text-green-700"><CheckIcon className="h-4 w-4" />Copied</span> : copied === "failed" ? <span className="text-xs text-red-600">Failed</span> : <CopyIcon className="h-4 w-4" />}
        </button>
      </div>
      {url && (
        <div className="flex gap-4 text-xs">
          <button type="button" disabled={pending} onClick={() => act(create, texts.replaceConfirm)} className="cursor-pointer text-blue-700 hover:underline disabled:opacity-50">Replace link</button>
          <button type="button" disabled={pending} onClick={() => act(revoke, texts.disableConfirm)} className="cursor-pointer text-red-600 hover:underline disabled:opacity-50">Disable link</button>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
