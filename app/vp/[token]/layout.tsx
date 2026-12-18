import type { Metadata } from "next";
import type { ReactNode } from "react";
import { VpPresence } from "./presence";
import { ChatWidget } from "@/app/_components/chat/chat-widget";

// The link is a secret: keep it out of search engines and out of the "Referer" header of any link clicked here
export const metadata: Metadata = {
  title: "HireVP",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function VpLayout({ children, params }: { children: ReactNode; params: Promise<{ token: string }> }) {
  const { token } = await params; // (still needed for the chat widget)
  return (
    <div className="min-h-screen bg-slate-50 text-gray-900">
      {children}
      <VpPresence />
      <ChatWidget as="vp" token={token} helpText={process.env.HELP_TEXT || "Need help? Message VP Care and we will sort it out."} />
    </div>
  );
}
