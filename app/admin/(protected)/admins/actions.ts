"use server";

import { revalidatePath } from "next/cache";
import { adminSession } from "@/lib/admin-auth";
import { EMAIL_RE, isUuid } from "@/lib/validation";

type Result = { error: string | null };

function message(error: { code?: string; message?: string }): string {
  if (error.code === "42501") return "Only a super admin can do that.";
  if (["P0002", "PT404", "23514", "22023"].includes(error.code ?? "")) return error.message ?? "Could not save.";
  console.error("Admins action failed:", error.code, error.message);
  return "Could not save. Please try again.";
}

export async function addAdminAction(email: string, fullName: string, role: string): Promise<Result> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  const cleanEmail = String(email).trim().toLowerCase();
  const name = String(fullName).trim();
  if (!EMAIL_RE.test(cleanEmail) || cleanEmail.length > 254) return { error: "Enter a valid email address." };
  if (!name || name.length > 200) return { error: "Enter the person's name." };
  if (!["admin", "super_admin"].includes(role)) return { error: "Choose a role." };
  const { error } = await admin.supabase.rpc("admin_add_admin", { p_email: cleanEmail, p_full_name: name, p_role: role });
  if (error) return { error: message(error) };
  revalidatePath("/admin/admins");
  return { error: null };
}

export async function setAdminRoleAction(id: string, role: string): Promise<Result> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  if (!isUuid(id) || !["admin", "super_admin"].includes(role)) return { error: "Invalid request." };
  const { error } = await admin.supabase.rpc("admin_set_admin_role", { p_id: id, p_role: role });
  if (error) return { error: message(error) };
  revalidatePath("/admin/admins");
  return { error: null };
}

export async function removeAdminAction(id: string): Promise<Result> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  if (!isUuid(id)) return { error: "Invalid request." };
  const { error } = await admin.supabase.rpc("admin_remove_admin", { p_id: id });
  if (error) return { error: message(error) };
  revalidatePath("/admin/admins");
  return { error: null };
}
