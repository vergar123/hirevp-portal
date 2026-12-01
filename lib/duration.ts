// ONE place for how durations are shown. Every screen uses these, so the
// format is always HH:MM (never decimal hours like 3.90h).
// Want a different style later? Change it here and the whole portal follows.

// 234 minutes -> "03:54". Whole minutes only, so it can never show "60" minutes.
export function formatMinutesHHMM(totalMinutes: number): string {
  const total = Number.isFinite(totalMinutes) ? Math.max(0, Math.round(totalMinutes)) : 0;
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

// 3.9 hours -> "03:54"
export function formatHHMM(hours: number): string {
  return formatMinutesHHMM(Number.isFinite(hours) ? hours * 60 : 0);
}
