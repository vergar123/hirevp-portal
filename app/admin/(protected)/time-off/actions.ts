"use server";

import { revalidatePath } from "next/cache";
import { adminSession, dbMessage } from "@/lib/admin-auth";
import { listFromEnv, sendEmail } from "@/lib/email";
import { isUuid } from "@/lib/validation";

type Result = { error: string | null };

export async function decideLeaveAction(requestId: string, approve: boolean, note: string, payKind: string | null = null): Promise<Result> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  if (!isUuid(requestId)) return { error: "Request not found." };
  const cleanNote = String(note ?? "").trim();
  if (cleanNote.length > 1000) return { error: "The note is too long (1000 characters at most)." };

  if (payKind !== null && payKind !== "paid" && payKind !== "unpaid") return { error: "Choose Paid or Unpaid." };

  const { data, error } = await admin.supabase.rpc("admin_decide_leave", { p_request_id: requestId, p_approve: approve, p_note: cleanNote || null, p_pay_kind: payKind });
  if (error) {
    console.error("decideLeaveAction failed:", error.code, error.message);
    return { error: error.code === "PT404" ? "This request was already decided, cancelled, or no longer exists." : dbMessage(error, "Could not save the decision.") };
  }
  const result = data as { vp_id: string; status: string; type_name: string; start_date: string; end_date: string; days: number };

  // Tell the VP (and, when approved, let the client know). Email problems never undo the decision.
  try {
    const { data: vp } = await admin.supabase
      .from("vps")
      .select("full_name, email, client_vp_assignments(ended_at, clients(contact_email, status))")
      .eq("id", result.vp_id)
      .is("client_vp_assignments.ended_at", null)
      .maybeSingle();
    if (vp) {
      const range = result.start_date === result.end_date ? result.start_date : `${result.start_date} to ${result.end_date}`;
      const first = String(vp.full_name).split(" ")[0];
      await sendEmail({
        to: String(vp.email),
        subject: `Your time off request was ${result.status}`,
        text: `Hi ${first},\n\nYour ${result.type_name} request (${range}, ${result.days === 0.5 ? "half day" : `${result.days} day(s)`}) was ${result.status}.${cleanNote ? `\n\nNote from VP Care: ${cleanNote}` : ""}\n\nYou can see it on your dashboard under "View my hours & time off".`,
      });
      if (approve) {
        const links = Array.isArray(vp.client_vp_assignments) ? vp.client_vp_assignments : [];
        const emails = links.flatMap((a: { clients: unknown }) => (Array.isArray(a.clients) ? a.clients : [a.clients])).map((c) => (c as { contact_email?: string } | null)?.contact_email ?? "").filter(Boolean);
        await sendEmail({
          to: [...new Set([...emails, ...listFromEnv("LEAVE_NOTIFY_EMAILS")])],
          subject: `${vp.full_name} will be off: ${range}`,
          text: `For your information: ${vp.full_name} has approved time off (${result.type_name}): ${range}.`,
        });
      }
    }
  } catch (e) {
    console.error("Decision email failed:", e);
  }

  revalidatePath("/admin/time-off");
  revalidatePath(`/admin/vps/${result.vp_id}`);
  revalidatePath("/admin/vps");
  return { error: null };
}

export async function setAllowanceAction(vpId: string, year: number, total: number): Promise<Result> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  if (!isUuid(vpId)) return { error: "VP not found." };
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return { error: "Invalid year." };
  if (!Number.isInteger(total) || total < 0 || total > 366) return { error: "Enter a whole number of days from 0 to 366." };
  const { error } = await admin.supabase.rpc("admin_set_leave_allowance", { p_vp_id: vpId, p_year: year, p_total: total });
  if (error) return { error: dbMessage(error, "Could not save the allowance.") };
  revalidatePath(`/admin/vps/${vpId}`);
  return { error: null };
}

/* ------------------------------ delete a filed leave ------------------------------ */

// The admin may delete any filed leave. The row is kept for the record (hidden everywhere else); the VP and clients are told.
export async function deleteLeaveAction(requestId: string, vpId: string, note: string): Promise<Result> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  if (!isUuid(requestId) || !isUuid(vpId)) return { error: "Request not found." };
  const { error } = await admin.supabase.rpc("admin_delete_leave", { p_request_id: requestId, p_note: String(note ?? "").trim().slice(0, 300) || null });
  if (error) return { error: error.code === "PT404" ? "This leave no longer exists." : dbMessage(error, "Could not delete the leave.") };
  revalidateLeave(vpId);
  return { error: null };
}

// Answer a VP's "Request to delete": approve = the leave is deleted, deny = it stays
export async function resolveDeleteRequestAction(requestId: string, vpId: string, approve: boolean, note: string): Promise<Result> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  if (!isUuid(requestId) || !isUuid(vpId)) return { error: "Request not found." };
  const { error } = await admin.supabase.rpc("admin_resolve_delete_request", { p_request_id: requestId, p_approve: approve, p_note: String(note ?? "").trim().slice(0, 300) || null });
  if (error) return { error: error.code === "PT404" ? "This delete request was already handled." : dbMessage(error, "Could not save your answer.") };
  revalidateLeave(vpId);
  return { error: null };
}

/* ------------------------------ credits ------------------------------ */

export async function addCreditsAction(vpId: string, days: number, reason: string): Promise<Result> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  if (!isUuid(vpId)) return { error: "VP not found." };
  if (!Number.isFinite(days) || days === 0 || Math.abs(days) > 366 || (days * 2) % 1 !== 0) return { error: "Enter a number of days in steps of 0.5 (not 0). Use a minus sign to take credits away." };
  const { error } = await admin.supabase.rpc("admin_add_leave_credits", { p_vp_id: vpId, p_days: days, p_reason: String(reason ?? "").trim().slice(0, 300) || null });
  if (error) return { error: dbMessage(error, "Could not save the credits.") };
  revalidateLeave(vpId);
  return { error: null };
}

// RESET: the current period (its credits and use) is closed and kept in the history; a new period starts at 0 credits
export async function resetCreditsAction(vpId: string, note: string): Promise<Result> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  if (!isUuid(vpId)) return { error: "VP not found." };
  const { error } = await admin.supabase.rpc("admin_reset_leave_credits", { p_vp_id: vpId, p_note: String(note ?? "").trim().slice(0, 300) || null });
  if (error) return { error: dbMessage(error, "Could not reset the time off.") };
  revalidateLeave(vpId);
  return { error: null };
}

function revalidateLeave(vpId: string) {
  revalidatePath("/admin/time-off");
  revalidatePath("/admin/notifications");
  revalidatePath("/admin/vps");
  revalidatePath(`/admin/vps/${vpId}`);
  revalidatePath(`/admin/vps/${vpId}/credits`);
}

// The admin files time off for a VP: it waits for approval (the note says "FILED by ADMIN"), unless the admin ticks "Approve right away"
const FILE_LEAVE_MESSAGE_CODES = new Set(["22023", "PT403", "PT409", "23P01"]); // these carry a message written for the admin
export async function fileLeaveForVpAction(input: {
  vpId: string; typeId: string; start: string; end: string; half: boolean; payKind: string | null; note: string; approveNow?: boolean;
}): Promise<Result> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  if (!isUuid(input.vpId) || !isUuid(input.typeId)) return { error: "VP or type not found." };
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!iso.test(input.start) || !iso.test(input.end)) return { error: "Pick a start date and an end date." };
  if (input.end < input.start) return { error: "The end date must not be before the start date." };
  if (input.half && input.start !== input.end) return { error: "A half day must be a single day." };
  if (input.payKind !== null && input.payKind !== "paid" && input.payKind !== "unpaid") return { error: "Choose Paid or Unpaid." };
  const note = String(input.note ?? "").trim();
  if (note.length > 900) return { error: "The note is too long (900 characters at most)." };

  const { error } = await admin.supabase.rpc("admin_file_leave", {
    p_vp_id: input.vpId, p_type_id: input.typeId, p_start: input.start, p_end: input.end,
    p_note: note || null, p_half: input.half, p_pay_kind: input.payKind, p_approve_now: input.approveNow === true,
  });
  if (error) {
    console.error("fileLeaveForVpAction failed:", error.code, error.message);
    const msg = error.message ? error.message.charAt(0).toUpperCase() + error.message.slice(1) + "." : "";
    return { error: FILE_LEAVE_MESSAGE_CODES.has(error.code ?? "") && msg ? msg : dbMessage(error, "Could not file the time off.") };
  }
  revalidateLeave(input.vpId);
  return { error: null };
}
