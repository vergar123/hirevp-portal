"use client";

import Image from "next/image";
import { useActionState, useState } from "react";
import { LiveClock } from "../../vp/[token]/clock-widgets";
import { login } from "../actions";

export default function AdminLoginPage() {
  const [state, formAction, pending] = useActionState(login, { error: null });
  const [nowMs] = useState(() => Date.now()); // the clock draws itself in the browser after load, so the server and browser text never differ

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="relative hidden bg-brand-gradient lg:block">
        <Image src="/hirevp-logo-white.png" alt="HireVP" width={520} height={127} priority className="absolute left-10 top-10 h-9 w-auto" />
        <div className="flex h-full items-center justify-center p-8">
          <LiveClock nowMs={nowMs} />
        </div>
        <p className="absolute bottom-12 left-10 max-w-sm font-[family-name:var(--font-heading)] text-3xl font-semibold leading-snug text-white">Hire Above the Rest.</p>
      </section>

      <section className="flex items-center justify-center p-6">
        <form action={formAction} className="w-full max-w-sm space-y-4">
          <Image src="/hirevp-logo.png" alt="HireVP" width={520} height={127} priority className="mx-auto mb-4 h-16 w-auto sm:h-20" />
          <h1 className="text-center text-2xl font-semibold">HireVP Admin</h1>
          <p className="text-center text-sm text-gray-600">Sign in to manage VPs, clients and time off.</p>

          <label className="block text-sm font-medium">
            Email
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/30"
            />
          </label>

          <label className="block text-sm font-medium">
            Password
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/30"
            />
          </label>

          {state.error && (
            <p role="alert" className="text-sm text-red-600">
              {state.error}
            </p>
          )}

          {/* orange is the brand's call-to-action color */}
          <button
            type="submit"
            disabled={pending}
            className="w-full cursor-pointer rounded-lg bg-[#fd7301] px-3 py-2.5 text-sm font-semibold text-[#141414] transition hover:bg-[#e66800] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pending ? "Signing in..." : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}
