import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { logout } from "../actions";
import { loadAlerts } from "@/lib/data";
import { ChatWidget } from "@/app/_components/chat/chat-widget";
import { AdminNav } from "./admin-nav";
import { UserMenu } from "./user-menu";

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

  // the admin check and the bell count do not depend on each other: ask both at once
  // (a failure of the bell never blocks the page; the layout still stops anyone who is not an admin)
  const [{ data: profile }, alertCount] = await Promise.all([
    supabase.from("admin_profiles").select("full_name, role").eq("id", user.id).maybeSingle(),
    loadAlerts()
      .then((a) => a.filter((x) => !x.dismissed).length)
      .catch((e) => {
        console.error("Could not load the admin alerts:", e);
        return 0;
      }),
  ]);
  if (!profile) redirect("/admin/login");

  return (
    <div className="min-h-screen bg-white">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-6 py-2">
          <Link href="/admin/vps" className="flex shrink-0 items-center gap-2.5" aria-label="HireVP Admin home">
            <Image src="/hirevp-logo.png" alt="HireVP" width={520} height={127} priority className="h-7 w-auto" />
            <span className="hidden rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-700 sm:block">Admin</span>
          </Link>
          <div className="min-w-0 flex-1">
            <AdminNav alertCount={alertCount} />
          </div>
          <UserMenu name={profile.full_name} roleLabel={profile.role === "super_admin" ? "Super Admin" : "Admin"} signOut={logout} />
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-6">{children}</main>
      <ChatWidget as="admin" />
    </div>
  );
}
