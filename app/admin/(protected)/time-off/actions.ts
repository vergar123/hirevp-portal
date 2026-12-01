"use server";

import { revalidatePath } from "next/cache";
import { adminSession, dbMessage } from "@/lib/admin-auth";
import { listFromEnv, sendEmail } from "@/lib/email";
import { isUuid } from "@/lib/validation";

type Result = { error: string | null };

export async function decideLeaveAction(requestId: string, approve: boolean, note: string): Promise<Result> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  if (!isUuid(requestId)) return { error: "Request not found." };
  const cleanNote = String(note ?? "").trim();
  if (cleanNote.length > 1000) return { error: "The note is too long (1000 characters at most)." };

  const { data, error } = await admin.supabase.rpc("admin_decide_leave", { p_request_id: requestId, p_approve: approve, p_note: cleanNote || null });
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
        text: `Hi ${first},\n\nYour ${result.type_name} request (${range}, ${result.days} day(s)) was ${result.status}.${cleanNote ? `\n\nNote from VP Care: ${cleanNote}` : ""}\n\nYou can see it on your dashboard under "View my hours & time off".`,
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
