"use client";

import type { ReactNode } from "react";
import { ConfirmDialog } from "@/app/_components/confirm-dialog";
import { setArchivedAction } from "./archive-actions";

// Archive / Restore button with its confirmation popup. A client component that takes plain props, because a server
// page cannot hand a function (the action call) to ConfirmDialog directly.
export function ArchiveDialog({
  kind,
  id,
  archived,
  buttonLabel,
  buttonClassName,
  title,
  message,
  afterHref,
}: {
  kind: "vp" | "client";
  id: string;
  archived: boolean; // true = archive it, false = restore it
  buttonLabel: ReactNode;
  buttonClassName: string;
  title: string;
  message: string;
  afterHref?: string;
}) {
  return (
    <ConfirmDialog
      buttonLabel={buttonLabel}
      buttonClassName={buttonClassName}
      title={title}
      message={message}
      confirmLabel={archived ? "Archive" : "Restore"}
      danger={archived}
      afterHref={afterHref}
      onConfirm={() => setArchivedAction(kind, id, archived)}
    />
  );
}
