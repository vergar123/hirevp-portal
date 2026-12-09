// Hours reports for finance: CSV, Excel and PDF, built from the real clock-in records.
// Every duration is HH:MM. In Excel the cells are real durations ([h]:mm) so they still add up.

import ExcelJS from "exceljs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ADMIN_TIMEZONE, ADMIN_TIMEZONE_LABEL } from "./attendance-rules";
import { formatMinutesHHMM } from "./duration";
import { describeSessionsMulti, type ClientSchedule, isValidTimeZone, localParts, parseDateKey, sessionMinutes, zonedToInstant, addDaysKey, type Session, type VpSchedule } from "./schedule";

const MAX_ROWS = 50_000;
const PAGE = 1000;

export type ExportFilters = { from: string; to: string; vpId?: string; clientId?: string };

export type ReportRow = {
  vp: string;
  email: string;
  client: string;
  shiftDate: string;
  clockIn: string;
  clockOut: string;
  minutes: number;
  lateMinutes: number;
  flag: string;
  vpTimezone: string;
};
export type SummaryRow = { vp: string; days: number; minutes: number; lates: number; noClockOut: number };
export type Report = { rows: ReportRow[]; summary: SummaryRow[]; filters: ExportFilters; vpLabel: string; clientLabel: string; truncated: boolean };

type Raw = Record<string, unknown>;
const one = (v: unknown): Raw => (Array.isArray(v) ? (v[0] as Raw) : (v as Raw)) ?? {};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function stamp(d: Date): string {
  const p = localParts(d, ADMIN_TIMEZONE);
  const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  return `${MONTHS[p.m - 1]} ${p.d}, ${p.y} ${h12}:${String(p.mi).padStart(2, "0")} ${p.h < 12 ? "AM" : "PM"}`;
}
const dayLabel = (key: string) => {
  const p = parseDateKey(key);
  return p ? `${MONTHS[p.m - 1]} ${p.d}, ${p.y}` : key;
};

export async function buildReport(supabase: SupabaseClient, f: ExportFilters): Promise<Report> {
  const a = parseDateKey(f.from)!, b = parseDateKey(addDaysKey(f.to, 1))!;
  const fromIso = zonedToInstant(a.y, a.m, a.d, 0, 0, ADMIN_TIMEZONE).toISOString();
  const toIso = zonedToInstant(b.y, b.m, b.d, 0, 0, ADMIN_TIMEZONE).toISOString();

  // A client filter also catches older records that have no client saved, for the VPs linked to that client
  let clientFilter = "";
  if (f.clientId) {
    const { data: links } = await supabase.from("client_vp_assignments").select("vp_id").eq("client_id", f.clientId);
    const ids = [...new Set((links ?? []).map((l) => String(l.vp_id)))];
    clientFilter = ids.length ? `client_id.eq.${f.clientId},and(client_id.is.null,vp_id.in.(${ids.join(",")}))` : `client_id.eq.${f.clientId}`;
  }

  const raw: Raw[] = [];
  let truncated = false;
  for (let from = 0; ; from += PAGE) {
    let q = supabase
      .from("attendance_records")
      .select("id, vp_id, client_id, clock_in_at, clock_out_at, no_clock_out, notes, vps!inner(full_name, email, timezone, work_days, shift_start, shift_end, schedule_type, archived_at), clients(company_name, contact_name)")
      .is("vps.archived_at", null) // archived VPs are left out
      .gte("clock_in_at", fromIso)
      .lt("clock_in_at", toIso)
      .order("clock_in_at")
      .order("id")
      .range(from, from + PAGE - 1);
    if (f.vpId) q = q.eq("vp_id", f.vpId);
    if (clientFilter) q = q.or(clientFilter);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    raw.push(...((data ?? []) as unknown as Raw[]));
    if (!data || data.length < PAGE) break;
    if (raw.length >= MAX_ROWS) { truncated = true; break; }
  }

  // group by VP so lateness and shift days use each VP's own schedule
  const byVp = new Map<string, Raw[]>();
  for (const r of raw) byVp.set(String(r.vp_id), [...(byVp.get(String(r.vp_id)) ?? []), r]);

  // each client's own schedule for these VPs (a link with no schedule of its own follows the VP's)
  const { data: links, error: linkError } = await supabase
    .from("client_vp_assignments")
    .select("vp_id, client_id, schedule_type, work_days, shift_start, shift_end, created_at")
    .in("vp_id", [...byVp.keys()])
    .order("created_at", { ascending: false }); // newest link wins
  if (linkError) throw new Error(linkError.message);

  const now = new Date();
  const rows: ReportRow[] = [];
  for (const list of byVp.values()) {
    const vp = one(list[0].vps);
    const tz = isValidTimeZone(String(vp.timezone)) ? String(vp.timezone) : "UTC";
    const schedule: VpSchedule = { timezone: tz, workDays: Array.isArray(vp.work_days) ? (vp.work_days as number[]).map(Number) : [1, 2, 3, 4, 5], shiftStart: vp.shift_start ? String(vp.shift_start) : null, shiftEnd: vp.shift_end ? String(vp.shift_end) : null, flexible: vp.schedule_type === "flexible" };
    const sessions: Session[] = list.map((r) => ({ clientId: r.client_id ? String(r.client_id) : null, clockIn: new Date(String(r.clock_in_at)), clockOut: r.clock_out_at ? new Date(String(r.clock_out_at)) : null, noClockOut: r.no_clock_out === true }));
    const seen = new Set<string>();
    const schedules: ClientSchedule[] = [];
    for (const l of (links ?? []) as Raw[]) {
      if (String(l.vp_id) !== String(list[0].vp_id) || seen.has(String(l.client_id))) continue;
      seen.add(String(l.client_id));
      schedules.push({
        clientId: String(l.client_id),
        schedule: l.schedule_type
          ? { timezone: tz, workDays: Array.isArray(l.work_days) ? (l.work_days as number[]).map(Number) : schedule.workDays, shiftStart: l.shift_start ? String(l.shift_start) : null, shiftEnd: l.shift_end ? String(l.shift_end) : null, flexible: l.schedule_type === "flexible" }
          : schedule,
      });
    }
    const info = describeSessionsMulti(schedules, schedule, sessions);
    list.forEach((r, i) => {
      const s = sessions[i];
      const m = sessionMinutes(s, now);
      const d = info.get(s);
      const client = one(r.clients);
      rows.push({
        vp: String(vp.full_name ?? "Unknown"),
        email: String(vp.email ?? ""),
        client: client.company_name ? String(client.company_name) : "",
        shiftDate: dayLabel(d?.shiftDate ?? ""),
        clockIn: stamp(s.clockIn),
        clockOut: s.clockOut ? stamp(s.clockOut) : "",
        minutes: m.invalid ? 0 : m.minutes,
        lateMinutes: d?.lateMinutes ?? 0,
        flag: m.invalid ? "No clock-out recorded" : !s.clockOut ? "Still clocked in" : "",
        vpTimezone: tz,
      });
    });
  }
  rows.sort((x, y) => x.vp.localeCompare(y.vp) || x.shiftDate.localeCompare(y.shiftDate) || x.clockIn.localeCompare(y.clockIn));

  const sum = new Map<string, { days: Set<string>; minutes: number; lates: number; noClockOut: number }>();
  for (const r of rows) {
    const e = sum.get(r.vp) ?? { days: new Set<string>(), minutes: 0, lates: 0, noClockOut: 0 };
    if (r.minutes > 0) e.days.add(r.shiftDate);
    e.minutes += r.minutes;
    if (r.lateMinutes > 0) e.lates++;
    if (r.flag === "No clock-out recorded") e.noClockOut++;
    sum.set(r.vp, e);
  }
  const summary: SummaryRow[] = [...sum.entries()].map(([vp, e]) => ({ vp, days: e.days.size, minutes: e.minutes, lates: e.lates, noClockOut: e.noClockOut })).sort((x, y) => x.vp.localeCompare(y.vp));

  return { rows, summary, filters: f, vpLabel: "", clientLabel: "", truncated };
}

/* ----------------------------------- CSV ----------------------------------- */

// A cell starting with = + - @ would be run as a formula by Excel, so it gets a leading apostrophe
const csvCell = (v: string | number) => {
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function buildCsv(report: Report): string {
  const line = (cells: (string | number)[]) => cells.map(csvCell).join(",");
  const out = [line(["VP", "Email", "Client", "Shift date", `Clock in (${ADMIN_TIMEZONE_LABEL})`, `Clock out (${ADMIN_TIMEZONE_LABEL})`, "Hours (HH:MM)", "Late (mins)", "Notes", "VP time zone"])];
  for (const r of report.rows) out.push(line([r.vp, r.email, r.client, r.shiftDate, r.clockIn, r.clockOut, formatMinutesHHMM(r.minutes), r.lateMinutes || "", r.flag, r.vpTimezone]));
  out.push("", line(["Summary"]), line(["VP", "Days worked", "Total hours (HH:MM)", "Late days", "Entries without clock-out"]));
  for (const s of report.summary) out.push(line([s.vp, s.days, formatMinutesHHMM(s.minutes), s.lates, s.noClockOut]));
  return "\uFEFF" + out.join("\r\n") + "\r\n"; // the BOM makes Excel read accented names correctly
}

/* ---------------------------------- Excel ---------------------------------- */

export async function buildXlsx(report: Report): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "HireVP Portal";
  const detail = wb.addWorksheet("Hours");
  detail.columns = [
    { header: "VP", key: "vp", width: 26 },
    { header: "Email", key: "email", width: 30 },
    { header: "Client", key: "client", width: 26 },
    { header: "Shift date", key: "shiftDate", width: 16 },
    { header: `Clock in (${ADMIN_TIMEZONE_LABEL})`, key: "in", width: 24 },
    { header: `Clock out (${ADMIN_TIMEZONE_LABEL})`, key: "out", width: 24 },
    { header: "Hours", key: "hours", width: 10 },
    { header: "Late (mins)", key: "late", width: 12 },
    { header: "Notes", key: "flag", width: 24 },
    { header: "VP time zone", key: "tz", width: 20 },
  ];
  for (const r of report.rows) {
    const row = detail.addRow({ vp: r.vp, email: r.email, client: r.client, shiftDate: r.shiftDate, in: r.clockIn, out: r.clockOut, hours: r.minutes / 1440, late: r.lateMinutes || null, flag: r.flag, tz: r.vpTimezone });
    row.getCell("hours").numFmt = "[h]:mm"; // a real duration: shows 08:02 and still sums correctly
  }
  detail.getRow(1).font = { bold: true };
  detail.views = [{ state: "frozen", ySplit: 1 }];

  const sum = wb.addWorksheet("Summary");
  sum.columns = [
    { header: "VP", key: "vp", width: 28 },
    { header: "Days worked", key: "days", width: 14 },
    { header: "Total hours", key: "hours", width: 14 },
    { header: "Late days", key: "lates", width: 12 },
    { header: "Entries without clock-out", key: "nco", width: 26 },
  ];
  for (const s of report.summary) {
    const row = sum.addRow({ vp: s.vp, days: s.days, hours: s.minutes / 1440, lates: s.lates, nco: s.noClockOut });
    row.getCell("hours").numFmt = "[h]:mm";
  }
  sum.getRow(1).font = { bold: true };
  const total = sum.addRow({ vp: "Total", days: null, hours: report.summary.reduce((x, s) => x + s.minutes, 0) / 1440, lates: report.summary.reduce((x, s) => x + s.lates, 0), nco: report.summary.reduce((x, s) => x + s.noClockOut, 0) });
  total.font = { bold: true };
  total.getCell("hours").numFmt = "[h]:mm";

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ----------------------------------- PDF ----------------------------------- */
// A small, dependency-free PDF writer: A4 landscape, Helvetica, one table. Enough for a clean printout.

const toLatin1 = (s: string) => Buffer.from(s.replace(/[^\x20-\x7E\xA0-\xFF]/g, "?"), "latin1");
const pdfText = (s: string) => toLatin1(s).toString("latin1").replace(/([\\()])/g, "\\$1");
const fit = (s: string, maxChars: number) => (s.length <= maxChars ? s : s.slice(0, Math.max(0, maxChars - 1)) + ".");

export function buildPdf(report: Report, title: string): Buffer {
  const W = 842, H = 595, MARGIN = 36;
  const cols: { head: string; w: number; get: (r: ReportRow) => string }[] = [
    { head: "VP", w: 120, get: (r) => r.vp },
    { head: "Client", w: 110, get: (r) => r.client },
    { head: "Shift date", w: 80, get: (r) => r.shiftDate },
    { head: "Clock in", w: 120, get: (r) => r.clockIn },
    { head: "Clock out", w: 120, get: (r) => r.clockOut },
    { head: "Hours", w: 45, get: (r) => formatMinutesHHMM(r.minutes) },
    { head: "Late", w: 40, get: (r) => (r.lateMinutes ? `${r.lateMinutes}m` : "") },
    { head: "Notes", w: 135, get: (r) => r.flag },
  ];
  type Line = { text: string; x: number; y: number; bold: boolean; size: number };
  const pages: Line[][] = [[]];
  let y = H - MARGIN;
  const put = (text: string, x: number, size = 8, bold = false) => pages[pages.length - 1].push({ text, x, y, bold, size });
  const newPage = () => { pages.push([]); y = H - MARGIN; };
  const header = () => { let x = MARGIN; for (const c of cols) { put(c.head, x, 8, true); x += c.w; } y -= 14; };

  put(title, MARGIN, 14, true); y -= 18;
  put(`${report.filters.from} to ${report.filters.to}  |  times in ${ADMIN_TIMEZONE_LABEL}  |  ${report.rows.length} entries${report.truncated ? " (limit reached)" : ""}`, MARGIN, 8); y -= 20;
  header();
  for (const r of report.rows) {
    if (y < MARGIN + 20) { newPage(); header(); }
    let x = MARGIN;
    for (const c of cols) { put(fit(c.get(r), Math.floor(c.w / 4.3)), x, 8); x += c.w; }
    y -= 12;
  }
  // summary
  if (y < MARGIN + 60 + report.summary.length * 12) newPage();
  y -= 16;
  put("Summary", MARGIN, 11, true); y -= 16;
  const sc = [["VP", 200], ["Days worked", 80], ["Total hours", 80], ["Late days", 70], ["No clock-out", 90]] as const;
  let x = MARGIN; for (const [h, w] of sc) { put(h, x, 8, true); x += w; } y -= 14;
  for (const s of report.summary) {
    if (y < MARGIN + 12) { newPage(); }
    x = MARGIN;
    [fit(s.vp, 44), String(s.days), formatMinutesHHMM(s.minutes), String(s.lates), String(s.noClockOut)].forEach((t, i) => { put(t, x, 8); x += sc[i][1]; });
    y -= 12;
  }

  // assemble the file: 1 catalog, 2 pages, 3-4 fonts, then (page, content) pairs
  const chunks: Buffer[] = [];
  const offsets: number[] = [];
  let len = 0;
  const add = (b: Buffer | string) => { const buf = typeof b === "string" ? Buffer.from(b, "latin1") : b; chunks.push(buf); len += buf.length; };
  const obj = (n: number, body: string) => { offsets[n] = len; add(`${n} 0 obj\n${body}\nendobj\n`); };
  add("%PDF-1.4\n");
  const pageObjs = pages.map((_, i) => 5 + i * 2);
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Kids [${pageObjs.map((n) => `${n} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  obj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  obj(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  pages.forEach((lines, i) => {
    const pageNo = 5 + i * 2, contentNo = pageNo + 1;
    const stream = lines.map((l) => `BT /${l.bold ? "F2" : "F1"} ${l.size} Tf ${l.x} ${l.y} Td (${pdfText(l.text)}) Tj ET`).join("\n") + `\nBT /F1 7 Tf ${W - MARGIN - 60} 18 Td (Page ${i + 1} of ${pages.length}) Tj ET`;
    obj(pageNo, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNo} 0 R >>`);
    const body = Buffer.from(stream, "latin1");
    offsets[contentNo] = len;
    add(`${contentNo} 0 obj\n<< /Length ${body.length} >>\nstream\n`);
    add(body);
    add("\nendstream\nendobj\n");
  });
  const count = 5 + pages.length * 2;
  const xref = len;
  add(`xref\n0 ${count}\n0000000000 65535 f \n` + offsets.slice(1, count).map((o) => String(o).padStart(10, "0") + " 00000 n \n").join(""));
  add(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(chunks);
}
