"use client";

import { ConfirmDialog } from "@/app/_components/confirm-dialog";
import { cancelDeleteRequestAction, requestDeleteLeaveAction } from "../actions";

// An approved leave cannot be deleted by the VP: they ask, and VP Care decides.
export function RequestDeleteButton({ token, requestId, requested }: { token: string; requestId: string; requested: boolean }) {
  if (requested) {
    return (
      <div className="space-y-1">
        <span className="inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">Delete requested</span>
        <ConfirmDialog
          buttonLabel="Cancel the request"
          buttonClassName="block cursor-pointer text-xs font-medium text-gray-600 underline-offset-2 hover:underline opacity-0 transition focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
          title="Cancel your delete request?"
          message="The leave stays as it is."
          confirmLabel="Yes, cancel it"
          onConfirm={() => cancelDeleteRequestAction(token, requestId)}
        />
      </div>
    );
  }
  return (
    <ConfirmDialog
      buttonLabel="Request to delete"
      buttonClassName="cursor-pointer text-xs font-medium text-red-600 underline-offset-2 hover:underline opacity-0 transition focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
      title="Request to delete this leave?"
      message="VP Care will be told and decides. The leave stays until they delete it."
      confirmLabel="Send request"
      danger
      noteLabel="Reason (optional)"
      onConfirm={(note) => requestDeleteLeaveAction(token, requestId, note)}
    />
  );
}
