import type { Metadata } from "next";
import type { ReactNode } from "react";
import { VpPresence } from "./presence";
import { VpAlarms } from "./vp-alarms";
import { alarmInfo, type AlarmInfo } from "@/lib/alarms";
import { isPlausibleToken } from "@/lib/token";
import { vpRpc, type VpOverview } from "@/lib/vp-api";
import { ChatWidget } from "@/app/_components/chat/chat-widget";
import { NotifySound } from "@/app/_components/notify-sound";

// The link is a secret: keep it out of search engines and out of the "Referer" header of any link clicked here
export const metadata: Metadata = {
  title: "HireVP",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function VpLayout({ children, params }: { children: ReactNode; params: Promise<{ token: string }> }) {
  const { token } = await params;
  // Is this VP clocked in right now? Then closing the tab on ANY VP page (also right after a reload, or a page opened directly) gets the warning.
  let clockedIn = false;
  let alarms: AlarmInfo | null = null;
  if (isPlausibleToken(token)) {
    try {
      const overview = await vpRpc<VpOverview>("vp_overview", { p_token: token });
      clockedIn = Boolean(overview.open_session);
      alarms = alarmInfo(overview);
    } catch {
      /* a bad link or a hiccup: the pages show their own error; no warning is better than a broken layout */
    }
  }
  return (
    <div className="min-h-screen bg-slate-50 text-gray-900">
      {children}
      <VpPresence token={token} initialWorking={clockedIn} />
      <NotifySound as="vp" token={token} />
      {alarms && <VpAlarms info={alarms} />}
      <ChatWidget as="vp" token={token} helpText={process.env.HELP_TEXT || "Need help? Message VP Care and we will sort it out."} />
    </div>
  );
}
