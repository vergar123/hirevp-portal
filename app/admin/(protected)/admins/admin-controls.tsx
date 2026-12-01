"use client";

import { useState, useTransition } from "react";
import { addAdminAction, removeAdminAction, setAdminRoleAction } from "./actions";

const FIELD = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500";

export function AddAdminForm() {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState("admin");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        setDone(false);
        start(async () => {
          const r = await addAdminAction(email, name, role);
          if (r.error) return setError(r.error);
          setEmail(""); setName(""); setDone(true);
        });
      }}
      className="space-y-4"
    >
      <p className="text-sm text-gray-600">The person must already have an account: in Supabase go to Authentication, then Users, then <b>Invite user</b>. Then add them here.</p>
      <div className="grid gap-4 sm:grid-cols-3">
        <input aria-label="Email" type="email" required placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} />
        <input aria-label="Name" required placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} className={FIELD} />
        <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)} className={FIELD}>
          <option value="admin">Admin</option>
          <option value="super_admin">Super admin</option>
        </select>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {done && <p role="status" className="text-sm text-green-700">Added. They can sign in now.</p>}
      <button type="submit" disabled={pending} className="cursor-pointer rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-60">{pending ? "Adding..." : "Add admin"}</button>
    </form>
  );
}

export function AdminRowActions({ id, role, isSelf }: { id: string; role: string; isSelf: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (isSelf) return <span className="text-xs text-gray-400">You</span>;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <select
        aria-label="Role"
        value={role}
        disabled={pending}
        onChange={(e) => { setError(null); start(async () => setError((await setAdminRoleAction(id, e.target.value)).error)); }}
        className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
      >
        <option value="admin">Admin</option>
        <option value="super_admin">Super admin</option>
      </select>
      <button
        type="button"
        disabled={pending}
        onClick={() => { if (confirm("Remove this admin? They will no longer be able to open the admin area.")) { setError(null); start(async () => setError((await removeAdminAction(id)).error)); } }}
        className="cursor-pointer text-xs text-red-600 hover:underline disabled:opacity-50"
      >
        Remove
      </button>
      {error && <span role="alert" className="text-xs text-red-600">{error}</span>}
    </div>
  );
}
