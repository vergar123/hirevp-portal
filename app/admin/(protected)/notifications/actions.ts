"use server";

import { revalidatePath } from "next/cache";
import { adminSession, dbMessage } from "@/lib/admin-auth";

export async function dismissAlertAction(key: string): Promise<{ error: string | null }> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  const k = String(key ?? "");
  if (!k || k.length > 200) return { error: "Notification not found." };
  const { error } = await admin.supabase.rpc("admin_dismiss_alert", { p_key: k });
  if (error) {
    console.error("dismissAlertAction failed:", error.code, error.message);
    return { error: dbMessage(error, "Could not dismiss the notification.") };
  }
  revalidatePath("/admin", "layout"); // the bell count, the banner and the list all change
  return { error: null };
}
