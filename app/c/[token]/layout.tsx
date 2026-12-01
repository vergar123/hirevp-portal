import type { Metadata } from "next";
import type { ReactNode } from "react";

// The link is a secret: keep it out of search engines and out of the "Referer" header of any link clicked here
export const metadata: Metadata = {
  title: "HireVP",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ClientLayout({ children }: { children: ReactNode }) {
  return <div className="min-h-screen bg-slate-50 text-gray-900">{children}</div>;
}
