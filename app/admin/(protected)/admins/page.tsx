import { adminSession } from "@/lib/admin-auth";
import { loadAdmins } from "@/lib/data";
import { LoadError } from "../load-error";
import { AddAdminForm, AdminRowActions } from "./admin-controls";

export default async function AdminsPage() {
  const me = await adminSession();
  let admins;
  try {
    admins = await loadAdmins();
  } catch (error) {
    return <LoadError error={error} />;
  }
  const isSuper = me?.role === "super_admin";

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Admins</h1>
      <section className="overflow-hidden rounded-2xl bg-white shadow-md ring-1 ring-slate-100">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-gray-600">
            <tr><th className="px-5 py-3">Name</th><th className="px-3 py-3">Email</th><th className="px-3 py-3">Role</th>{isSuper && <th className="px-3 py-3" />}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {admins.map((a) => (
              <tr key={a.id}>
                <td className="px-5 py-4 font-medium">{a.full_name}</td>
                <td className="px-3 py-4 text-gray-600">{a.email}</td>
                <td className="px-3 py-4"><span className={`rounded-full px-3 py-1 text-xs font-semibold ${a.role === "super_admin" ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-gray-700"}`}>{a.role === "super_admin" ? "Super admin" : "Admin"}</span></td>
                {isSuper && <td className="px-3 py-4"><AdminRowActions id={a.id} role={a.role} isSelf={a.id === me?.userId} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {isSuper ? (
        <section className="rounded-2xl bg-white p-6 shadow-md ring-1 ring-slate-100">
          <h2 className="mb-3 text-lg font-semibold">Add an admin</h2>
          <AddAdminForm />
        </section>
      ) : (
        <p className="text-sm text-gray-500">Only a super admin can add or remove admins.</p>
      )}
    </div>
  );
}
