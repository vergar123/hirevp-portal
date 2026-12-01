import Link from "next/link";

export default function HomePage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-sm rounded-2xl bg-white p-8 text-center shadow-md ring-1 ring-slate-100">
        <h1 className="text-xl font-semibold">HireVP Portal</h1>
        <p className="mt-2 text-sm text-gray-600">Use the private link VP Care sent you to open your dashboard.</p>
        <Link href="/admin" className="mt-6 inline-block text-sm font-medium text-blue-700 hover:underline">
          Admin sign in
        </Link>
      </div>
    </main>
  );
}
