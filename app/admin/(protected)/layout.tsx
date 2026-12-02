import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { logout } from "../actions";
import { loadAlerts } from "@/lib/data";
import { AdminNav } from "./admin-nav";

export default async function ProtectedAdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const supabase = await createClient();

  // getUser() re-validates the token with Supabase Auth.
  // getSession() only reads the cookie, so it must not be trusted server-side.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/admin/login");

  const { data: profile } = await supabase
    .from("admin_profiles")
    .select("full_name, role")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile) redirect("/admin/login");

  // the bell: how many things need the admin (delete requests, 1-year resets, 3-month credits). A failure here never blocks the page.
  let alertCount = 0;
  try {
    alertCount = (await loadAlerts()).length;
  } catch (e) {
    console.error("Could not load the admin alerts:", e);
  }

  return (
    <div className="min-h-screen bg-white">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3">
          <div className="flex items-center gap-8">
            <span className="font-semibold text-blue-700">HireVP Admin</span>
            <AdminNav alertCount={alertCount} />
          </div>
          <form action={logout} className="flex items-center gap-4 text-sm">
            <span>
              {profile.full_name}
              <span className="ml-2 text-xs text-gray-500">
                {profile.role === "super_admin" ? "Super Admin" : "Admin"}
              </span>
            </span>
            <button
              type="submit"
              className="cursor-pointer rounded-lg px-3 py-1.5 text-gray-700 transition hover:bg-blue-50 hover:text-blue-700"
            >
              Sign out
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-6">{children}</main>
    </div>
  );
}
