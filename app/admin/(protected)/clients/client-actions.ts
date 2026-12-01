"use server";

import { revalidatePath } from "next/cache";
import { adminSession, dbMessage } from "@/lib/admin-auth";
import { getStore, newImageKey, processImage } from "@/lib/files";
import { EMAIL_RE, isUuid } from "@/lib/validation";

const PHONE_RE = /^[0-9+()\-.\s]{5,40}$/;

export type SaveResult = { error: string | null };

export async function saveClientAction(formData: FormData): Promise<SaveResult> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };

  const id = String(formData.get("id") ?? "") || undefined;
  const companyName = String(formData.get("companyName") ?? "").trim();
  const contactName = String(formData.get("contactName") ?? "").trim();
  const contactEmail = String(formData.get("contactEmail") ?? "").trim();
  const contactPhone = String(formData.get("contactPhone") ?? "").trim();
  const vpIds = [...new Set(formData.getAll("vpIds").map(String))];
  const logo = formData.get("logo");
  const removeLogo = formData.get("removeLogo") === "1";

  if (id && !isUuid(id)) return { error: "Client not found." };
  if (!companyName) return { error: "Company name is required." };
  if (companyName.length > 200) return { error: "Company name is too long." };
  if (contactName.length > 200) return { error: "Client name is too long." };
  if (contactEmail && (contactEmail.length > 254 || !EMAIL_RE.test(contactEmail))) return { error: "Email looks invalid." };
  if (contactPhone && !PHONE_RE.test(contactPhone)) return { error: "Phone number looks invalid." };
  if (!vpIds.every(isUuid)) return { error: "Invalid VP selected." };

  // Check the logo first, so a bad file never leaves a half-saved client
  let logoBytes: Buffer | null = null;
  if (logo instanceof File && logo.size > 0) {
    const processed = await processImage(Buffer.from(await logo.arrayBuffer()));
    if (!processed.ok) return { error: processed.error };
    logoBytes = processed.bytes;
  }

  const fields = {
    p_company_name: companyName,
    p_contact_name: contactName || null,
    p_contact_email: contactEmail || null,
    p_contact_phone: contactPhone || null,
    p_vp_ids: vpIds,
  };

  let clientId = id;
  if (id) {
    const { error } = await admin.supabase.rpc("update_client_with_vps", { p_client_id: id, ...fields });
    if (error) {
      console.error("saveClientAction failed:", error.code, error.message);
      return { error: dbMessage(error, "Could not save the client. Please try again.") };
    }
  } else {
    const { data, error } = await admin.supabase.rpc("create_client_with_vps", fields);
    if (error) {
      console.error("saveClientAction failed:", error.code, error.message);
      return { error: dbMessage(error, "Could not save the client. Please try again.") };
    }
    clientId = String(data);
  }

  // The logo is stored after the client exists
  if (clientId && (logoBytes || removeLogo)) {
    try {
      const { data: before } = await admin.supabase.from("clients").select("logo_path").eq("id", clientId).maybeSingle();
      const oldKey = before?.logo_path ? String(before.logo_path) : null;
      let newKey: string | null = null;
      if (logoBytes) {
        newKey = newImageKey("client", clientId);
        await getStore().put(newKey, logoBytes, "image/webp");
      }
      const { error } = await admin.supabase.from("clients").update({ logo_path: newKey }).eq("id", clientId);
      if (error) throw new Error(error.message);
      if (oldKey) await getStore().remove(oldKey).catch(() => {});
    } catch (e) {
      console.error("Logo save failed:", e);
      revalidatePath("/admin/clients");
      return { error: "The client was saved, but the logo could not be stored. Try the logo again." };
    }
  }

  revalidatePath("/admin/clients");
  revalidatePath("/admin/vps");
  if (clientId) revalidatePath(`/admin/clients/${clientId}`);
  return { error: null };
}
