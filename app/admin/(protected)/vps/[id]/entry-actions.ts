"use server";

import { revalidatePath } from "next/cache";
import { adminSession, dbMessage } from "@/lib/admin-auth";
import { isUuid } from "@/lib/validation";

export type EntryEdit = {
  id: string | null; // null = a new entry
  clockIn?: string; // ISO instants
  clockOut?: string | null;
  clientId?: string | null;
  remove?: boolean;
};

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

// Saves the admin's corrections for one VP, all together (the database applies them all or none).
export async function saveEntriesAction(vpId: string, edits: EntryEdit[], reason: string): Promise<{ error: string | null }> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  if (!isUuid(vpId)) return { error: "VP not found." };
  if (!Array.isArray(edits) || edits.length === 0 || edits.length > 20) return { error: "Nothing to save." };

  const payload = [];
  for (const e of edits) {
    if (e.id !== null && !isUuid(String(e.id))) return { error: "Entry not found." };
    if (e.clientId && !isUuid(e.clientId)) return { error: "Client not found." };
    if (e.remove) {
      if (!e.id) return { error: "Entry not found." };
      payload.push({ id: e.id, delete: true });
      continue;
    }
    if (!e.clockIn || !ISO.test(e.clockIn) || Number.isNaN(Date.parse(e.clockIn))) return { error: "Check the clock-in time." };
    if (e.clockOut && (!ISO.test(e.clockOut) || Number.isNaN(Date.parse(e.clockOut)))) return { error: "Check the clock-out time." };
    payload.push({ id: e.id, clock_in: e.clockIn, clock_out: e.clockOut || null, client_id: e.clientId || null });
  }

  const { error } = await admin.supabase.rpc("admin_save_time_entries", { p_vp: vpId, p_entries: payload, p_reason: String(reason ?? "").trim().slice(0, 300) || null });
  if (error) {
    // PT422 / PT409 messages are written for the admin ("clock-out must be after clock-in"), so they are shown as they are
    if (error.code === "PT422" || error.code === "PT409") return { error: error.message.charAt(0).toUpperCase() + error.message.slice(1) + "." };
    return { error: dbMessage(error, "Could not save the changes. Try again.") };
  }
  for (const path of [`/admin/vps/${vpId}`, "/admin/vps", "/admin/clients", "/admin/export"]) revalidatePath(path);
  revalidatePath("/admin/clients/[id]", "page");
  return { error: null };
}
