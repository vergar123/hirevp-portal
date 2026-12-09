// How a VP's status is worded and colored, shared by the VPs tab, the Clients tab and the profile.

import { ADMIN_TIMEZONE_LABEL } from "./attendance-rules";
import type { VpKind, VpStatus } from "./schedule";
import { formatMinutes } from "./whatsapp";

// Rows that need a follow-up (the "Needs attention" filter and the WhatsApp button)
export const needsAttention = (kind: VpKind) => kind === "overdue" || kind === "late" || kind === "stale";

// Most urgent first when sorting by status
export const RANK: Record<VpKind, number> = {
  overdue: 0,
  stale: 1,
  late: 2,
  ontime: 3,
  soon: 4,
  leave: 5,
  done: 6,
  unscheduled: 7,
  flexible: 6,
};

// Text inside the colored pill under each VP's name
export function pillText(d: VpStatus): string {
  // On a break the VP is NOT "working": the pill says BREAK (the break time is not counted in the hours)
  if (d.onBreak && (d.kind === "ontime" || d.kind === "late")) return "BREAK";
  return basePillText(d);
}

function basePillText(d: VpStatus): string {
  switch (d.kind) {
    case "overdue":
      return `Overdue clock-in (${d.shift})`;
    case "stale":
      return "No clock-out recorded";
    case "late":
      return `Working late (${formatMinutes(d.lateMinutes ?? 0)})`;
    case "ontime":
      return "Working on time";
    case "soon":
      return d.shift ? `Shift starts (${d.shift})` : "Not scheduled";
    case "done":
      return "Shift completed";
    case "unscheduled":
      return "No schedule set";
    case "flexible":
      return "Flexible schedule";
    case "leave":
      return "On approved time off";
  }
}

export type ChipTone = "working" | "break" | "late" | "idle";

// What the Clients tab shows for the same VP, so both tabs always agree
export function chipFromStatus(d: VpStatus): { tone: ChipTone; label: string; hint: string } {
  const tz = ADMIN_TIMEZONE_LABEL;
  switch (d.kind) {
    case "ontime":
      return d.onBreak
        ? { tone: "break", label: "BREAK", hint: `On a break · in since ${d.since} · Shift ${d.window} (${tz})` }
        : { tone: "working", label: "Working", hint: `In since ${d.since} · Shift ${d.window} (${tz})` };
    case "late":
      return {
        tone: d.onBreak ? "break" : "working",
        label: d.onBreak ? "BREAK" : "Working",
        hint: `In since ${d.since}, ${formatMinutes(d.lateMinutes ?? 0)} late · Shift ${d.window} (${tz})`,
      };
    case "overdue":
      return { tone: "late", label: "Not clocked in", hint: `Shift started ${d.shift} · no clock-in yet` };
    case "stale":
      return { tone: "late", label: "No clock-out", hint: `Clocked in ${d.since}, no clock-out recorded` };
    case "done":
      return { tone: "idle", label: "Clocked out", hint: `Finished shift ${d.window} (${tz})` };
    case "soon":
      return d.shift
        ? { tone: "idle", label: `Starts ${d.shift}`, hint: `Next shift ${d.window} (${tz})` }
        : { tone: "idle", label: "Not scheduled", hint: "No upcoming shift" };
    case "unscheduled":
      return { tone: "idle", label: "No schedule", hint: "This VP has no shift set yet" };
    case "flexible":
      return { tone: "idle", label: "Flexible", hint: "Flexible schedule: not clocked in right now" };
    case "leave":
      return { tone: "idle", label: "On leave", hint: "Approved time off today" };
  }
}
