"use client";

import { useState, type ReactNode } from "react";
import { longDate } from "../date-picker";

const COLORS = ["bg-blue-600", "bg-emerald-600", "bg-violet-600", "bg-orange-600", "bg-rose-600", "bg-teal-600", "bg-indigo-600", "bg-amber-600"];
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}
const colorOf = (name: string) => COLORS[[...name].reduce((n, ch) => n + ch.charCodeAt(0), 0) % COLORS.length];

// A round picture; initials on a colour when there is no picture (or it fails to load)
export function Avatar({ name, src, size = 36, brand = false, online }: { name: string; src?: string | null; size?: number; brand?: boolean; online?: boolean }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const style = { width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.38)) };
  const face =
    src && failedSrc !== src ? (
      // eslint-disable-next-line @next/next/no-img-element -- these are served by our own checked routes, not optimizable static files
      <img src={src} alt="" style={style} className="shrink-0 rounded-full bg-slate-200 object-cover" onError={() => setFailedSrc(src)} />
    ) : (
      <span aria-hidden style={style} className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white ${brand ? "bg-blue-600" : colorOf(name)}`}>
        {brand ? "VP" : initials(name)}
      </span>
    );
  if (online === undefined) return face;
  // the green dot = online (nothing is drawn when offline)
  return (
    <span className="relative inline-flex shrink-0">
      {face}
      {online && <span title="Online" className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-green-500 ring-2 ring-white" />}
    </span>
  );
}

// "Online", or "Last seen 5 min ago" / "Offline" when we have never seen them
export function presenceText(online: boolean, lastSeen: string | null | undefined, nowMs: number): string {
  if (online) return "Online";
  if (!lastSeen) return "Offline";
  const mins = Math.max(1, Math.round((nowMs - new Date(lastSeen).getTime()) / 60_000));
  if (mins < 60) return `Last seen ${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `Last seen ${hours} hr ago`;
  return `Last seen ${Math.round(hours / 24)} d ago`;
}

export const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

export function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

// the list: "3:05 PM" today, "Yesterday", "Mon" this week, else "Dec 3"
export function listTime(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (sameDay(d, now)) return timeLabel(iso);
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return "Yesterday";
  if (now.getTime() - d.getTime() < 6 * 864e5) return d.toLocaleDateString([], { weekday: "short" });
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

// the divider inside a chat: "Today", "Yesterday" or "December 3rd, 2026"
export function dayLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (sameDay(d, now)) return "Today";
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return "Yesterday";
  return longDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
}

export function Icon({ d, className = "h-5 w-5" }: { d: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      {d}
    </svg>
  );
}
export const ChatIcon = ({ className }: { className?: string }) => <Icon className={className} d={<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.6-.8L3 21l1.9-5.1A8.4 8.4 0 1 1 21 11.5z" />} />;
export const CloseIcon = ({ className }: { className?: string }) => <Icon className={className} d={<path d="M18 6 6 18M6 6l12 12" />} />;
export const BackIcon = ({ className }: { className?: string }) => <Icon className={className} d={<path d="m15 18-6-6 6-6" />} />;
export const SendIcon = ({ className }: { className?: string }) => <Icon className={className} d={<path d="m22 2-7 20-4-9-9-4zM22 2 11 13" />} />;
export const ImageIcon = ({ className }: { className?: string }) => <Icon className={className} d={<><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" /></>} />;
export const GifIcon = ({ className }: { className?: string }) => <Icon className={className} d={<><rect x="2" y="5" width="20" height="14" rx="3" /><path d="M10 10.5a2 2 0 1 0 0 3v-1.2H8.8M13.5 9.5v5M16 14.5v-5h2.5M16 12h2" /></>} />;
export const PlusIcon = ({ className }: { className?: string }) => <Icon className={className} d={<path d="M12 5v14M5 12h14" />} />;
export const PencilIcon = ({ className }: { className?: string }) => <Icon className={className} d={<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />} />;
export const TrashIcon = ({ className }: { className?: string }) => <Icon className={className} d={<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />} />;
export const SmileIcon = ({ className }: { className?: string }) => <Icon className={className} d={<><circle cx="12" cy="12" r="10" /><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01" /></>} />;
export const MegaphoneIcon = ({ className }: { className?: string }) => <Icon className={className} d={<><path d="m3 11 18-5v12L3 14z" /><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" /></>} />;

// The round picture of the shared Announcement thread
// The HireVP icon (white bird on the brand black), same look as the HireVP chat photo
export function AnnouncementAvatar({ size = 36 }: { size?: number }) {
  return (
    <span aria-hidden style={{ width: size, height: size }} className="inline-flex shrink-0 items-center justify-center rounded-full bg-[#141414]">
      {/* eslint-disable-next-line @next/next/no-img-element -- tiny static icon */}
      <img src="/hirevp-icon-white.png" alt="" style={{ width: Math.round(size * 0.6), height: Math.round(size * 0.6) }} className="object-contain" />
    </span>
  );
}

// What the person sees as the name of a conversation partner. The database still calls them "VP Care" / "Announcement"; only the display changes.
export function chatName(other: { kind: string; name: string }): string {
  if (other.kind === "announcement") return "HireVP - Announcement";
  if (other.kind === "admin") return "HireVP - Admin";
  return other.name;
}
