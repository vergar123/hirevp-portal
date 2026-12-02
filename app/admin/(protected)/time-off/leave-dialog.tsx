"use client";

import type { ReactNode } from "react";
import { ConfirmDialog } from "@/app/_components/confirm-dialog";
import { deleteLeaveAction, resolveDeleteRequestAction } from "./actions";

// The Delete / "Delete it" / "Keep it" buttons of the time-off board, with their confirmation popups. Client component
// with plain props: the server page cannot pass the action calls to ConfirmDialog itself.
export function LeaveDialog({
  op,
  requestId,
  vpId,
  buttonLabel,
  buttonClassName,
  buttonTitle,
  title,
  message,
  confirmLabel,
  danger = false,
}: {
  op: "delete" | "approve-delete-request" | "decline-delete-request";
  requestId: string;
  vpId: string;
  buttonLabel: ReactNode;
  buttonClassName: string;
  buttonTitle?: string;
  title: string;
  message: ReactNode;
  confirmLabel: string;
  danger?: boolean;
}) {
  return (
    <ConfirmDialog
      buttonLabel={buttonLabel}
      buttonClassName={buttonClassName}
      buttonTitle={buttonTitle}
      title={title}
      message={message}
      confirmLabel={confirmLabel}
      danger={danger}
      noteLabel="Note to the VP (optional)"
      onConfirm={(note) =>
        op === "delete" ? deleteLeaveAction(requestId, vpId, note) : resolveDeleteRequestAction(requestId, vpId, op === "approve-delete-request", note)
      }
    />
  );
}
