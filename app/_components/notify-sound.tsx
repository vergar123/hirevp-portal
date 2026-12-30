"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { playChime } from "./sound";

const CHECK_MS = 45_000;

// Rings when a NEW notification arrives (admin: Notifications bell; VP / client: their bell) and refreshes the page data so the
// bell shows it. Chat messages ring from the chat widget itself. It also keeps checking while the tab is in the background.
export function NotifySound({ as, token = null }: { as: "admin" | "vp" | "client"; token?: string | null }) {
  const router = useRouter();
  const last = useRef<number | null>(null);

  useEffect(() => {
    let stopped = false;
    const check = async () => {
      try {
        const res = await fetch("/api/notify-count", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ as, token }), cache: "no-store" });
        if (!res.ok || stopped) return;
        const d = (await res.json()) as { unread?: number };
        if (typeof d.unread !== "number") return;
        const prev = last.current;
        last.current = d.unread;
        if (prev === null || d.unread === prev) return; // the first answer only sets the starting point
        if (d.unread > prev) playChime();
        router.refresh(); // the bell and lists show the new count
      } catch {
        /* offline: the next check tries again */
      }
    };
    void check();
    const id = setInterval(() => void check(), CHECK_MS);
    return () => { stopped = true; clearInterval(id); };
  }, [as, token, router]);

  return null;
}
