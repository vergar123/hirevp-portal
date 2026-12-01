// Small date wording shared by the pages that show a week or a month (all dates are "YYYY-MM-DD" keys).
import { parseDateKey } from "./schedule";

export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const dateLabel = (key: string) => {
  const p = parseDateKey(key);
  return p ? `${MONTHS[p.m - 1]} ${p.d}, ${p.y}` : key;
};
export const shortDate = (key: string) => {
  const p = parseDateKey(key);
  return p ? `${MONTHS[p.m - 1]} ${p.d}` : key;
};
export const rangeLabel = (start: string, end: string) => (start === end ? dateLabel(start) : `${dateLabel(start)} - ${dateLabel(end)}`);
export const first = (v: string | string[] | undefined) => (Array.isArray(v) ? (v[0] ?? "") : (v ?? ""));
