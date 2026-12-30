import type { Metadata } from "next";
import type { ReactNode } from "react";
import { sweepAwaySessions } from "@/lib/sweep";
import { ChatWidget } from "@/app/_components/chat/chat-widget";
import { NotifySound } from "@/app/_components/notify-sound";

// The link is a secret: keep it out of search engines and out of the "Referer" header of any link clicked here
export const metadata: Metadata = {
  title: "HireVP",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function ClientLayout({ children, params }: { children: ReactNode; params: Promise<{ token: string }> }) {
  const { token } = await params;
  await sweepAwaySessions(); // a VP whose tab was closed stops showing "Working" here
  return (
    <div className="min-h-screen bg-slate-50 text-gray-900">
      {children}
      <NotifySound as="client" token={token} />
      <ChatWidget as="client" token={token} helpText={process.env.HELP_TEXT || "Need help? Message VP Care and we will sort it out."} />
    </div>
  );
}
