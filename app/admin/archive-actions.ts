"use server";

import { revalidatePath } from "next/cache";
import { adminSession, dbMessage } from "@/lib/admin-auth";
import { isUuid } from "@/lib/validation";

// Archive / restore a VP or a client. Nothing is deleted: an archived VP or client disappears from every list, search,
// picker, dashboard and export until it is restored from the Archives page (its links work again after a restore).
export async function setArchivedAction(kind: "vp" | "client", id: string, archived: boolean): Promise<{ error: string | null }> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  if (kind !== "vp" && kind !== "client") return { error: "Unknown item." };
  if (!isUuid(id)) return { error: "Not found." };
  const { error } = await admin.supabase.rpc("admin_set_archived", { p_kind: kind, p_id: id, p_archived: archived });
  if (error) {
    return { error: error.code === "PT404" ? (archived ? "This is already archived." : "This is not archived.") : dbMessage(error, archived ? "Could not archive." : "Could not restore.") };
  }
  for (const path of ["/admin/vps", "/admin/clients", "/admin/archives", "/admin/time-off", "/admin/notifications", "/admin/export"]) revalidatePath(path);
  revalidatePath(kind === "vp" ? `/admin/vps/${id}` : `/admin/clients/${id}`);
  return { error: null };
}
