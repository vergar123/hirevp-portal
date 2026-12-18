"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { appOrigin } from "@/lib/app-url";
import { DESKTOP_ONLY_MESSAGE, isMobileRequest } from "@/lib/device";
import { sendEmail, listFromEnv } from "@/lib/email";
import { MAX_ATTACHMENTS, MAX_ATTACHMENTS_TOTAL_BYTES, MAX_ATTACHMENTS_TOTAL_MB, checkAttachment, getStore, newAttachmentKey } from "@/lib/files";
import { isPlausibleToken } from "@/lib/token";
import { vpErrorMessage, vpRpc, type VpOverview } from "@/lib/vp-api";

export type Result = { error: string | null };

async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "").trim();
}

async function run(token: string, work: () => Promise<unknown>): Promise<Result> {
  if (!isPlausibleToken(token)) return { error: "This link is no longer valid. Ask VP Care for a new one." };
  try {
    await work();
    revalidatePath(`/vp/${token}`, "layout");
    return { error: null };
  } catch (e) {
    return { error: vpErrorMessage(e) };
  }
}

// Clock in / out and breaks are for desktop and laptop browsers only
async function desktopOnly(token: string, work: () => Promise<unknown>): Promise<Result> {
  if (isMobileRequest(await headers())) return { error: DESKTOP_ONLY_MESSAGE };
  return run(token, work);
}

export const clockInAction = async (token: string, clientId: string | null): Promise<Result> =>
  desktopOnly(token, async () => vpRpc("vp_clock_in", { p_token: token, p_client_id: clientId || null, p_ip: await clientIp() }));

export const clockOutAction = async (token: string): Promise<Result> =>
  desktopOnly(token, async () => vpRpc("vp_clock_out", { p_token: token, p_ip: await clientIp() }));

export const breakStartAction = async (token: string): Promise<Result> => desktopOnly(token, () => vpRpc("vp_break_start", { p_token: token }));
export const breakEndAction = async (token: string): Promise<Result> => desktopOnly(token, () => vpRpc("vp_break_end", { p_token: token }));
export const markNotificationsReadAction = async (token: string): Promise<Result> =>
  run(token, () => vpRpc("vp_mark_notifications_read", { p_token: token }));
export const cancelLeaveAction = async (token: string, requestId: string): Promise<Result> =>
  run(token, () => vpRpc("vp_cancel_leave", { p_token: token, p_request_id: requestId }));

// "Request to delete": the VP cannot delete an approved leave themselves; VP Care decides (the admin sees it in Notifications)
export async function requestDeleteLeaveAction(token: string, requestId: string, note: string): Promise<Result> {
  const cleanNote = String(note ?? "").trim().slice(0, 300);
  const result = await run(token, () => vpRpc("vp_request_delete_leave", { p_token: token, p_request_id: requestId, p_note: cleanNote || null }));
  if (result.error) return result;
  try {
    const overview = await vpRpc<VpOverview>("vp_overview", { p_token: token });
    const origin = await appOrigin();
    await sendEmail({
      to: listFromEnv("LEAVE_NOTIFY_EMAILS"),
      subject: `${overview.vp.full_name} asked to delete a filed leave`,
      text: `${overview.vp.full_name} asked VP Care to delete a leave they filed.${cleanNote ? `\n\nTheir note: ${cleanNote}` : ""}\n\nAnswer it here: ${origin}/admin/notifications`,
    });
  } catch (e) {
    console.error("Delete-request email failed:", e);
  }
  return result;
}
export const cancelDeleteRequestAction = async (token: string, requestId: string): Promise<Result> =>
  run(token, () => vpRpc("vp_cancel_delete_request", { p_token: token, p_request_id: requestId }));

/* ------------------------------ request time off ------------------------------ */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function requestLeaveAction(token: string, _prev: Result, formData: FormData): Promise<Result> {
  if (!isPlausibleToken(token)) return { error: "This link is no longer valid. Ask VP Care for a new one." };

  const typeId = String(formData.get("type") ?? "");
  const start = String(formData.get("start") ?? "");
  const end = String(formData.get("end") ?? "");
  const note = String(formData.get("note") ?? "").trim();
  const half = formData.get("half") === "1";
  if (!typeId) return { error: "Choose the type of time off." };
  if (!DATE_RE.test(start) || !DATE_RE.test(end)) return { error: "Pick a start date and an end date." };
  if (end < start) return { error: "The end date must not be before the start date." };
  if (half && start !== end) return { error: "A half day must be a single day." };
  if (note.length > 1000) return { error: "The notes are too long (1000 characters at most)." };

  // Check every file BEFORE creating the request, so a bad file never leaves a half-made request
  const files = (formData.getAll("files") as File[]).filter((f) => f && typeof f.arrayBuffer === "function" && f.size > 0);
  if (files.length > MAX_ATTACHMENTS) return { error: `You can attach up to ${MAX_ATTACHMENTS} files.` };
  if (files.reduce((n, f) => n + f.size, 0) > MAX_ATTACHMENTS_TOTAL_BYTES) return { error: `The files are too big together (${MAX_ATTACHMENTS_TOTAL_MB} MB at most in total).` };
  const checked: { name: string; mime: string; bytes: Buffer }[] = [];
  for (const f of files) {
    const bytes = Buffer.from(await f.arrayBuffer());
    const c = checkAttachment(f.name, bytes);
    if (!c.ok) return { error: c.error };
    checked.push({ name: c.name, mime: c.mime, bytes });
  }

  let requestId: string;
  let days: number;
  let overview: VpOverview;
  let typeName = "Time off";
  try {
    const created = await vpRpc<{ id: string; days: number }>("vp_request_leave", { p_token: token, p_type_id: typeId, p_start: start, p_end: end, p_note: note || null, p_half: half });
    requestId = created.id;
    days = created.days;
    overview = await vpRpc<VpOverview>("vp_overview", { p_token: token });
    const lo = await vpRpc<{ types: { id: string; name: string }[] }>("vp_leave_overview", { p_token: token });
    typeName = lo.types.find((t) => t.id === typeId)?.name ?? "Time off"; // from the database, not from the form
  } catch (e) {
    return { error: vpErrorMessage(e) };
  }

  // Files go to private storage, then are recorded against the request
  let failed = 0;
  if (checked.length > 0) {
    try {
      const store = getStore();
      for (const f of checked) {
        try {
          const key = newAttachmentKey(requestId, f.name);
          await store.put(key, f.bytes, f.mime);
          await vpRpc("vp_add_leave_attachment", { p_token: token, p_request_id: requestId, p_path: key, p_name: f.name, p_mime: f.mime, p_size: f.bytes.length });
        } catch (e) {
          failed++;
          console.error("Attachment failed:", e);
        }
      }
    } catch (e) {
      failed = checked.length;
      console.error("File storage unavailable:", e);
    }
  }

  // Tell VP Care (and the client) there is a new request. Never blocks the VP.
  try {
    const origin = await appOrigin();
    const range = start === end ? start : `${start} to ${end}`;
    const recipients = [...listFromEnv("LEAVE_NOTIFY_EMAILS"), ...overview.clients.map((c) => c.contact_email ?? "").filter(Boolean)];
    await sendEmail({
      to: [...new Set(recipients)],
      subject: `Time off request: ${overview.vp.full_name} (${range})`,
      text: `${overview.vp.full_name} asked for ${days} day(s) of ${typeName}: ${range}.${note ? `\n\nNote from ${overview.vp.full_name}: ${note}` : ""}\n\nThe client can approve or deny it from their dashboard link. VP Care can also decide: ${origin}/admin/time-off`,
    });
  } catch (e) {
    console.error("Notification email failed:", e);
  }

  revalidatePath(`/vp/${token}`, "layout");
  redirect(`/vp/${token}/hours${failed ? "?files=failed" : ""}`);
}
