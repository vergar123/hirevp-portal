// After a RESET the Time off list shows only the CURRENT credit period. Leaves that started before the reset date are not
// deleted: they stay in the VP's Credits history. A leave that is still waiting for a decision (or a delete request) always
// stays in the list, because somebody still has to answer it. (The time log marks, PTO/UTO, still use every approved leave.)
export function inCurrentPeriod<T extends { start_date: string; status: string; delete_requested_at?: string | null }>(requests: T[], periodStart: string | null | undefined): T[] {
  if (!periodStart) return requests;
  return requests.filter((r) => r.start_date >= periodStart || r.status === "pending" || Boolean(r.delete_requested_at));
}
