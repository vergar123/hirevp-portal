"use server";

import { revalidatePath } from "next/cache";
import { adminSession, dbMessage } from "@/lib/admin-auth";
import { encryptToken, hashToken, newToken } from "@/lib/token";
import { isUuid } from "@/lib/validation";

type Result = { error: string | null };

// Create (or replace) the client's private link. Only the hash and an encrypted copy are stored.
export async function createClientLinkAction(clientId: string): Promise<Result> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  if (!isUuid(clientId)) return { error: "Client not found." };
  try {
    const token = newToken();
    const { error } = await admin.supabase.rpc("admin_issue_client_token", { p_client_id: clientId, p_token_hash: hashToken(token), p_token_enc: encryptToken(token) });
    if (error) return { error: dbMessage(error, "Could not create the link.") };
  } catch (e) {
    console.error("createClientLinkAction failed:", e);
    return { error: e instanceof Error && /TOKEN_ENCRYPTION_KEY/.test(e.message) ? "The server is missing TOKEN_ENCRYPTION_KEY (see the README)." : "Could not create the link." };
  }
  revalidatePath(`/admin/clients/${clientId}`);
  return { error: null };
}

export async function revokeClientLinkAction(clientId: string): Promise<Result> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  if (!isUuid(clientId)) return { error: "Client not found." };
  const { error } = await admin.supabase.rpc("admin_revoke_client_token", { p_client_id: clientId });
  if (error) return { error: dbMessage(error, "Could not disable the link.") };
  revalidatePath(`/admin/clients/${clientId}`);
  return { error: null };
}
