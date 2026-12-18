"use server";

import { revalidatePath } from "next/cache";
import { adminSession, dbMessage } from "@/lib/admin-auth";

// "Mark all as read": dismisses every alert that is still counting. Done in small parallel batches with the existing one-alert function
// (no database change needed); an alert that fails is skipped and counted, the rest still go through.
export async function dismissAllAlertsAction(): Promise<{ error: string | null }> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  const { data, error } = await admin.supabase.rpc("admin_alerts");
  if (error) {
    console.error("dismissAllAlertsAction could not load the alerts:", error.code, error.message);
    return { error: dbMessage(error, "Could not load the notifications.") };
  }
  const keys = ((data ?? []) as { key: string; dismissed: boolean }[]).filter((a) => !a.dismissed).map((a) => a.key);
  let failed = 0;
  for (let i = 0; i < keys.length; i += 10) {
    const results = await Promise.all(keys.slice(i, i + 10).map((k) => admin.supabase.rpc("admin_dismiss_alert", { p_key: k })));
    for (const r of results) if (r.error) { failed++; console.error("dismissAllAlertsAction failed for one alert:", r.error.code, r.error.message); }
  }
  revalidatePath("/admin", "layout");
  return { error: failed ? `${failed} notification${failed === 1 ? "" : "s"} could not be marked as read. Try again.` : null };
}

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
