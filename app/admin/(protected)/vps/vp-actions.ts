"use server";

import { revalidatePath } from "next/cache";
import { adminSession, dbMessage } from "@/lib/admin-auth";
import { getStore, newImageKey, processImage } from "@/lib/files";
import { normalizePhone } from "@/lib/phone";
import { encryptToken, hashToken, newToken } from "@/lib/token";
import { parseDateKey } from "@/lib/schedule";
import { EMAIL_RE, isUuid, isValidTimeZone } from "@/lib/validation";

export type VpSaveResult = { error: string | null; id?: string };

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const STATUSES = ["active", "paused", "offboarded"];

export async function saveVpAction(formData: FormData): Promise<VpSaveResult> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };

  const id = String(formData.get("id") ?? "") || undefined;
  const fullName = String(formData.get("fullName") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const timezone = String(formData.get("timezone") ?? "").trim();
  const status = String(formData.get("status") ?? "active");
  const shiftStart = String(formData.get("shiftStart") ?? "").trim();
  const shiftEnd = String(formData.get("shiftEnd") ?? "").trim();
  const workDays = [...new Set(formData.getAll("workDays").map(Number))].filter((n) => Number.isInteger(n) && n >= 1 && n <= 7).sort();
  const clientIds = [...new Set(formData.getAll("clientIds").map(String))];
  const employmentType = String(formData.get("employmentType") ?? "full_time");
  const hiredOn = String(formData.get("hiredOn") ?? "").trim();
  const timeOffEnabled = formData.get("timeOffEnabled") !== "0";
  const scheduleType = String(formData.get("scheduleType") ?? "fixed");
  const weeklyHoursRaw = String(formData.get("weeklyHours") ?? "").trim();
  type Cfg = { hiredOn: string; scheduleType: string; workDays: number[]; shiftStart: string; shiftEnd: string; weeklyHours: string };
  const clientCfg: Record<string, Cfg> = {};
  for (const c of clientIds) {
    try {
      const raw = JSON.parse(String(formData.get(`clientCfg:${c}`) ?? "{}")) as Partial<Cfg>;
      clientCfg[c] = {
        hiredOn: String(raw.hiredOn ?? "").trim(),
        scheduleType: String(raw.scheduleType ?? "fixed"),
        workDays: [...new Set((Array.isArray(raw.workDays) ? raw.workDays : []).map(Number))].filter((n) => Number.isInteger(n) && n >= 1 && n <= 7).sort(),
        shiftStart: String(raw.shiftStart ?? "").trim(),
        shiftEnd: String(raw.shiftEnd ?? "").trim(),
        weeklyHours: String(raw.weeklyHours ?? "").trim(),
      };
    } catch {
      return { error: "Could not read a client's schedule. Please try again." };
    }
  }
  const photo = formData.get("photo");
  const removePhoto = formData.get("removePhoto") === "1";

  if (id && !isUuid(id)) return { error: "VP not found." };
  if (!fullName) return { error: "Name is required." };
  if (fullName.length > 200) return { error: "Name is too long." };
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return { error: "Enter a valid email address." };
  if (!isValidTimeZone(timezone)) return { error: "Choose the VP's time zone." };
  if (!STATUSES.includes(status)) return { error: "Choose a valid status." };
  if (employmentType !== "full_time" && employmentType !== "part_time") return { error: "Choose full-time or part-time." };
  if (hiredOn && (!/^\d{4}-\d{2}-\d{2}$/.test(hiredOn) || !parseDateKey(hiredOn))) return { error: "Enter a valid hire date." };
  if (!clientIds.every(isUuid)) return { error: "Invalid client selected." };
  for (const c of clientIds) {
    const k = clientCfg[c];
    if (!k.hiredOn || !/^\d{4}-\d{2}-\d{2}$/.test(k.hiredOn) || !parseDateKey(k.hiredOn)) return { error: "Enter a valid date of hire for each client." };
    if (k.scheduleType !== "fixed" && k.scheduleType !== "flexible") return { error: "Choose a fixed or flexible schedule for each client." };
    if (k.scheduleType === "flexible") {
      const h = k.weeklyHours === "" ? null : Number(k.weeklyHours);
      if (h !== null && (!Number.isFinite(h) || h <= 0 || h > 80)) return { error: "Weekly hours must be between 1 and 80." };
    } else {
      if (Boolean(k.shiftStart) !== Boolean(k.shiftEnd)) return { error: "Set both the shift start and the shift end for each client, or leave both empty." };
      if (k.shiftStart && (!TIME_RE.test(k.shiftStart) || !TIME_RE.test(k.shiftEnd))) return { error: "Enter the shift times like 22:00." };
      if (k.shiftStart && k.shiftStart === k.shiftEnd) return { error: "The shift start and end can't be the same time." };
      if (k.shiftStart && k.workDays.length === 0) return { error: "Pick the days this VP works for each client." };
    }
  }
  if (scheduleType !== "fixed" && scheduleType !== "flexible") return { error: "Choose a fixed or flexible schedule." };
  const flexible = scheduleType === "flexible";
  const weeklyHours = weeklyHoursRaw === "" ? null : Number(weeklyHoursRaw);
  if (flexible && weeklyHours !== null && (!Number.isFinite(weeklyHours) || weeklyHours <= 0 || weeklyHours > 80)) return { error: "Weekly hours must be between 1 and 80." };
  if (clientIds.length === 0 && !flexible && Boolean(shiftStart) !== Boolean(shiftEnd)) return { error: "Set both the shift start and the shift end, or leave both empty." };
  if (clientIds.length === 0 && !flexible && shiftStart && (!TIME_RE.test(shiftStart) || !TIME_RE.test(shiftEnd))) return { error: "Enter the shift times like 21:00." };
  if (clientIds.length === 0 && !flexible && shiftStart && shiftStart === shiftEnd) return { error: "The shift start and end can't be the same time." };
  if (clientIds.length === 0 && !flexible && shiftStart && workDays.length === 0) return { error: "Pick the days this VP works." };

  const phone = normalizePhone(String(formData.get("phone") ?? ""), timezone);
  if (!phone.ok) return { error: phone.error };

  let photoBytes: Buffer | null = null;
  if (photo instanceof File && photo.size > 0) {
    const processed = await processImage(Buffer.from(await photo.arrayBuffer()));
    if (!processed.ok) return { error: processed.error };
    photoBytes = processed.bytes;
  }

  const fields = {
    p_full_name: fullName,
    p_email: email,
    p_phone: phone.value,
    p_timezone: timezone,
    p_work_days: flexible ? [1, 2, 3, 4, 5, 6, 7] : workDays.length ? workDays : [1, 2, 3, 4, 5],
    p_shift_start: flexible ? null : shiftStart || null,
    p_shift_end: flexible ? null : shiftEnd || null,
    p_status: status,
    p_client_ids: clientIds,
    p_employment_type: employmentType,
    p_hired_on: hiredOn || null,
    p_time_off_enabled: timeOffEnabled,
    p_client_cfg: Object.fromEntries(clientIds.map((c) => [c, { hired_on: clientCfg[c].hiredOn, schedule_type: clientCfg[c].scheduleType, work_days: clientCfg[c].workDays, shift_start: clientCfg[c].shiftStart || null, shift_end: clientCfg[c].shiftEnd || null, weekly_hours: clientCfg[c].scheduleType === "flexible" && clientCfg[c].weeklyHours !== "" ? Number(clientCfg[c].weeklyHours) : null }])),
    p_schedule_type: scheduleType,
    p_weekly_hours: flexible ? weeklyHours : null,
  };

  let vpId = id;
  if (id) {
    const { error } = await admin.supabase.rpc("update_vp_with_clients", { p_vp_id: id, ...fields });
    if (error) {
      console.error("saveVpAction failed:", error.code, error.message);
      return { error: dbMessage(error, "Could not save the VP. Please try again.") };
    }
  } else {
    const { data, error } = await admin.supabase.rpc("create_vp_with_clients", fields);
    if (error) {
      console.error("saveVpAction failed:", error.code, error.message);
      return { error: dbMessage(error, "Could not save the VP. Please try again.") };
    }
    vpId = String(data);
  }

  if (vpId && (photoBytes || removePhoto)) {
    try {
      const { data: before } = await admin.supabase.from("vps").select("photo_path").eq("id", vpId).maybeSingle();
      const oldKey = before?.photo_path ? String(before.photo_path) : null;
      let newKey: string | null = null;
      if (photoBytes) {
        newKey = newImageKey("vp", vpId);
        await getStore().put(newKey, photoBytes, "image/webp");
      }
      const { error } = await admin.supabase.from("vps").update({ photo_path: newKey }).eq("id", vpId);
      if (error) throw new Error(error.message);
      if (oldKey) await getStore().remove(oldKey).catch(() => {});
    } catch (e) {
      console.error("Photo save failed:", e);
      revalidatePath("/admin/vps");
      return { error: "The VP was saved, but the photo could not be stored. Try the photo again.", id: vpId };
    }
  }

  revalidatePath("/admin/vps");
  if (vpId) revalidatePath(`/admin/vps/${vpId}`);
  revalidatePath("/admin/clients");
  return { error: null, id: vpId };
}

/* ------------------------------ the VP's dashboard link ------------------------------ */

export async function createLinkAction(vpId: string): Promise<{ error: string | null }> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  if (!isUuid(vpId)) return { error: "VP not found." };
  try {
    const token = newToken();
    const { error } = await admin.supabase.rpc("admin_issue_vp_token", { p_vp_id: vpId, p_token_hash: hashToken(token), p_token_enc: encryptToken(token) });
    if (error) return { error: dbMessage(error, "Could not create the link.") };
  } catch (e) {
    console.error("createLinkAction failed:", e);
    return { error: e instanceof Error && /TOKEN_ENCRYPTION_KEY/.test(e.message) ? "The server is missing TOKEN_ENCRYPTION_KEY (see the README)." : "Could not create the link." };
  }
  revalidatePath(`/admin/vps/${vpId}`);
  return { error: null };
}

export async function revokeLinkAction(vpId: string): Promise<{ error: string | null }> {
  const admin = await adminSession();
  if (!admin) return { error: "Please sign in again." };
  if (!isUuid(vpId)) return { error: "VP not found." };
  const { error } = await admin.supabase.rpc("admin_revoke_vp_token", { p_vp_id: vpId });
  if (error) return { error: dbMessage(error, "Could not disable the link.") };
  revalidatePath(`/admin/vps/${vpId}`);
  return { error: null };
}
