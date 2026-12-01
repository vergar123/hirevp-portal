import { adminSession } from "@/lib/admin-auth";
import { buildCsv, buildPdf, buildReport, buildXlsx } from "@/lib/export";
import { addDaysKey, parseDateKey } from "@/lib/schedule";
import { isUuid } from "@/lib/validation";

const MAX_DAYS = 366;

// Finance exports. Admin only, and every export is written to the (append-only) audit log.
export async function GET(req: Request) {
  const admin = await adminSession();
  if (!admin) return new Response("Unauthorized", { status: 401 });

  const q = new URL(req.url).searchParams;
  const from = q.get("from") ?? "";
  const to = q.get("to") ?? "";
  const format = q.get("format") ?? "";
  const vpId = q.get("vp") || undefined;
  const clientId = q.get("client") || undefined;

  if (!parseDateKey(from) || !parseDateKey(to)) return new Response("Choose a start and an end date.", { status: 400 });
  if (to < from) return new Response("The end date must not be before the start date.", { status: 400 });
  if (to > addDaysKey(from, MAX_DAYS - 1)) return new Response(`Choose a range of at most ${MAX_DAYS} days.`, { status: 400 });
  if (!["csv", "xlsx", "pdf"].includes(format)) return new Response("Choose a format.", { status: 400 });
  if ((vpId && !isUuid(vpId)) || (clientId && !isUuid(clientId))) return new Response("Invalid filter.", { status: 400 });

  try {
    const report = await buildReport(admin.supabase, { from, to, vpId, clientId });

    const { error: logError } = await admin.supabase.from("report_exports").insert({
      exported_by: admin.userId,
      client_id: clientId ?? null,
      vp_id: vpId ?? null,
      period_start: from,
      period_end: to,
      format,
    });
    if (logError) {
      console.error("Export log failed:", logError.message);
      return new Response("Could not record the export. Nothing was downloaded.", { status: 500 });
    }

    const base = `hirevp-hours_${from}_to_${to}`;
    const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
    if (format === "csv") {
      return new Response(buildCsv(report), { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${base}.csv"` } });
    }
    if (format === "xlsx") {
      const bytes = await buildXlsx(report);
      return new Response(new Uint8Array(bytes), { headers: { ...headers, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${base}.xlsx"` } });
    }
    return new Response(new Uint8Array(buildPdf(report, "HireVP hours report")), { headers: { ...headers, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${base}.pdf"` } });
  } catch (error) {
    console.error("Export failed:", error);
    return new Response("The export failed. Please try again.", { status: 500 });
  }
}
