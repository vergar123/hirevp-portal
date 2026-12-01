// Server Actions and route handlers are public endpoints, so each one confirms the caller is a real admin.
import { createClient } from "@/lib/supabase/server";

export async function adminSession() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("admin_profiles").select("id, role").eq("id", user.id).maybeSingle();
  return data ? { supabase, userId: user.id, role: String(data.role) } : null;
}

// Maps a database error to something an admin can act on
export function dbMessage(error: { code?: string; message?: string } | null | undefined, fallback: string): string {
  switch (error?.code) {
    case "23505":
      return "That value already exists (for example, a VP with the same email).";
    case "23503":
      return "One of the selected items no longer exists.";
    case "23514":
      return "Some of the details are not valid. Check the phone number and the shift times.";
    case "42501":
    case "PT403":
      return "You don't have permission to do that.";
    case "P0002":
    case "PT404":
      return "That record was not found.";
    default:
      return fallback;
  }
}
