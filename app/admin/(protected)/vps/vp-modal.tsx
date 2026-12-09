"use client";

import { MAX_IMAGE_BYTES, MAX_IMAGE_MB } from "@/lib/upload-limits";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { initialsOf } from "@/app/_components/avatar";
import { SearchPicker } from "@/app/_components/search-picker";
import { CameraIcon, XIcon } from "../icons";
import { saveVpAction } from "./vp-actions";

type ClientOption = { id: string; name: string };

// One client's date of hire and schedule for the VP (a VP can be hired on different days and work different shifts for each client)
export type ClientCfg = {
  hiredOn: string; // YYYY-MM-DD
  scheduleType: "fixed" | "flexible";
  workDays: number[];
  shiftStart: string; // "HH:MM"
  shiftEnd: string;
  weeklyHours: string;
};

export type VpModalInitial = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  timezone: string;
  workDays: number[];
  shiftStart: string; // "HH:MM"
  shiftEnd: string;
  scheduleType: "fixed" | "flexible";
  weeklyHours: string; // target hours per week for a flexible VP
  status: string;
  employmentType: "full_time" | "part_time";
  hiredOn: string; // YYYY-MM-DD
  timeOffEnabled: boolean;
  clientIds: string[];
  clientCfg: Record<string, ClientCfg>; // client id -> that client's date of hire and schedule for this VP
  photoUrl: string | null;
};

const DAYS = [
  [1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [7, "Sun"],
] as const;
const COMMON_ZONES = ["Asia/Manila", "Asia/Kolkata", "Africa/Johannesburg", "America/Chicago", "America/New_York", "America/Los_Angeles", "Europe/London", "Australia/Sydney", "UTC"];

const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

const FIELD = "w-full rounded-lg bg-slate-100 px-3 py-3 text-sm outline-none transition focus:bg-white focus:ring-2 focus:ring-blue-500";

function Labeled({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-gray-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-gray-500">{hint}</span>}
    </label>
  );
}

function ScheduleEditor({ value, onChange }: { value: Pick<ClientCfg, "scheduleType" | "workDays" | "shiftStart" | "shiftEnd" | "weeklyHours">; onChange: (patch: Partial<ClientCfg>) => void }) {
  const toggleDay = (n: number) => onChange({ workDays: value.workDays.includes(n) ? value.workDays.filter((x) => x !== n) : [...value.workDays, n] });
  return (
    <div>
      <div className="mb-3 flex gap-2" role="group" aria-label="Schedule type">
        {([["fixed", "Fixed shift"], ["flexible", "Flexible"]] as const).map(([v, label]) => (
          <button key={v} type="button" aria-pressed={value.scheduleType === v} onClick={() => onChange({ scheduleType: v })} className={`cursor-pointer rounded-lg border px-3 py-1.5 text-sm transition ${value.scheduleType === v ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-gray-600 hover:border-blue-300"}`}>{label}</button>
        ))}
      </div>
      {value.scheduleType === "flexible" ? (
        <>
          <Labeled label="Target hours per week"><input aria-label="Target hours per week" type="number" min={1} max={80} step="0.5" value={value.weeklyHours} onChange={(e) => onChange({ weeklyHours: e.target.value })} className={FIELD} /></Labeled>
          <p className="mt-2 text-xs text-gray-500">No fixed shift: any day, any hour. Never marked late or absent; the dashboard tracks the week&apos;s hours against the target.</p>
        </>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Work days">
            {DAYS.map(([n, label]) => (
              <button key={n} type="button" aria-pressed={value.workDays.includes(n)} onClick={() => toggleDay(n)} className={`cursor-pointer rounded-lg border px-3 py-1.5 text-sm transition ${value.workDays.includes(n) ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-gray-600 hover:border-blue-300"}`}>{label}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Labeled label="Shift starts"><input aria-label="Shift starts" type="time" value={value.shiftStart} onChange={(e) => onChange({ shiftStart: e.target.value })} className={FIELD} /></Labeled>
            <Labeled label="Shift ends"><input aria-label="Shift ends" type="time" value={value.shiftEnd} onChange={(e) => onChange({ shiftEnd: e.target.value })} className={FIELD} /></Labeled>
          </div>
          <p className="mt-2 text-xs text-gray-500">Days are the days a shift <b>starts</b>. If the end is earlier than the start, the shift crosses midnight (for example 22:00 to 06:00). Leave both empty if there is no fixed shift.</p>
        </>
      )}
    </div>
  );
}

export function VpModal({
  open,
  closeHref,
  clients,
  zones,
  initial,
}: {
  open: boolean;
  closeHref: string;
  clients: ClientOption[];
  zones: string[];
  initial?: VpModalInitial;
}) {
  const router = useRouter();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [fullName, setFullName] = useState(initial?.fullName ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [timezone, setTimezone] = useState(initial?.timezone ?? "Asia/Manila");
  const [workDays, setWorkDays] = useState<number[]>(initial?.workDays ?? [1, 2, 3, 4, 5]);
  const [shiftStart, setShiftStart] = useState(initial?.shiftStart ?? "");
  const [shiftEnd, setShiftEnd] = useState(initial?.shiftEnd ?? "");
  const [scheduleType, setScheduleType] = useState<"fixed" | "flexible">(initial?.scheduleType ?? "fixed");
  const [weeklyHours, setWeeklyHours] = useState(initial?.weeklyHours ?? "40");
  const [status, setStatus] = useState(initial?.status ?? "active");
  const [employmentType, setEmploymentType] = useState<"full_time" | "part_time">(initial?.employmentType ?? "full_time");
  const [hiredOn, setHiredOn] = useState(initial?.hiredOn ?? "");
  const [timeOffEnabled, setTimeOffEnabled] = useState(initial?.timeOffEnabled ?? true);
  const [clientIds, setClientIds] = useState<string[]>(initial?.clientIds ?? []);
  const [clientCfg, setClientCfg] = useState<Record<string, ClientCfg>>(initial?.clientCfg ?? {});
  // what a client shows until its own schedule is set: the schedule typed in the (no-client) section
  const cfgOf = (cid: string): ClientCfg => clientCfg[cid] ?? { hiredOn: hiredOn || todayKey(), scheduleType, workDays, shiftStart, shiftEnd, weeklyHours };
  const setCfg = (cid: string, patch: Partial<ClientCfg>) => setClientCfg((m) => ({ ...m, [cid]: { ...cfgOf(cid), ...patch } }));
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(initial?.photoUrl ?? null);
  const [removePhoto, setRemovePhoto] = useState(false);

  const editing = Boolean(initial);
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const data = new FormData();
    if (initial?.id) data.set("id", initial.id);
    data.set("fullName", fullName);
    data.set("email", email);
    data.set("phone", phone);
    data.set("timezone", timezone);
    data.set("status", status);
    data.set("shiftStart", shiftStart);
    data.set("shiftEnd", shiftEnd);
    data.set("scheduleType", scheduleType);
    data.set("weeklyHours", weeklyHours);
    data.set("employmentType", employmentType);
    data.set("hiredOn", hiredOn);
    data.set("timeOffEnabled", timeOffEnabled ? "1" : "0");
    workDays.forEach((d) => data.append("workDays", String(d)));
    clientIds.forEach((c) => { data.append("clientIds", c); data.set(`clientCfg:${c}`, JSON.stringify(cfgOf(c))); });
    if (photo) data.set("photo", photo);
    if (removePhoto) data.set("removePhoto", "1");
    startTransition(async () => {
      try {
        const result = await saveVpAction(data);
        if (result.error) return setError(result.error);
        router.replace(closeHref);
      } catch {
        setError("Could not reach the server. Check your connection and try again.");
      }
    });
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => { if (open) router.replace(closeHref); }}
      onCancel={(e) => { if (pending) e.preventDefault(); }}
      className="m-auto w-full max-w-xl rounded-2xl p-0 shadow-xl backdrop:bg-black/50"
    >
      <form onSubmit={submit} className="max-h-[90vh] space-y-5 overflow-y-auto p-6">
        <div className="flex items-start justify-between">
          <h2 id={titleId} className="text-lg font-semibold">{editing ? "Edit virtual professional" : "Add new virtual professional"}</h2>
          <button type="button" aria-label="Close" disabled={pending} onClick={() => router.replace(closeHref)} className="cursor-pointer rounded-lg p-1 text-gray-500 transition hover:bg-gray-100 disabled:opacity-50">
            <XIcon className="h-5 w-5" />
          </button>
        </div>

        <div className="flex items-center gap-4">
          <button type="button" aria-label="Choose a photo" onClick={() => fileInput.current?.click()} className="group relative flex h-24 w-24 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-2xl bg-blue-500 text-3xl font-semibold text-white transition">
            {preview && !removePhoto ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="" className="h-full w-full object-cover" />
            ) : (
              <span>{initialsOf(fullName)}</span>
            )}
            <span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition group-hover:opacity-100"><CameraIcon className="h-6 w-6" /></span>
          </button>
          <div className="text-sm text-gray-600">
            <button type="button" onClick={() => fileInput.current?.click()} className="cursor-pointer font-medium text-blue-700 hover:underline">{preview && !removePhoto ? "Change photo" : "Upload photo"}</button>
            {preview && !removePhoto && <button type="button" onClick={() => { setRemovePhoto(true); setPhoto(null); }} className="ml-3 cursor-pointer text-red-600 hover:underline">Remove</button>}
            <div className="mt-1 text-xs text-gray-500">JPG, PNG or WebP. Only admins can change it.</div>
          </div>
          <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0] ?? null; if (f && f.size > MAX_IMAGE_BYTES) { e.target.value = ""; setError(`That image is too large (${MAX_IMAGE_MB} MB at most). Choose a smaller one.`); return; } setPhoto(f); setRemovePhoto(false); if (f) setPreview(URL.createObjectURL(f)); }} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Labeled label="Full name *"><input aria-label="Full name" required autoFocus maxLength={200} value={fullName} onChange={(e) => setFullName(e.target.value)} className={FIELD} /></Labeled>
          <Labeled label="Email *"><input aria-label="Email" required type="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} /></Labeled>
          <Labeled label="Phone (WhatsApp)" hint="With the country code, like +639171234567. A leading 0 works for the Philippines, India and South Africa."><input aria-label="Phone" type="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} className={FIELD} /></Labeled>
          <Labeled label="Time zone *" hint="Where the VP works. Their shift times are in this zone.">
            <select aria-label="Time zone" value={timezone} onChange={(e) => setTimezone(e.target.value)} className={FIELD}>
              <optgroup label="Common">{COMMON_ZONES.map((z) => <option key={z} value={z}>{z}</option>)}</optgroup>
              <optgroup label="All">{zones.filter((z) => !COMMON_ZONES.includes(z)).map((z) => <option key={z} value={z}>{z}</option>)}</optgroup>
            </select>
          </Labeled>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Labeled label="Employment">
            <select aria-label="Employment" value={employmentType} onChange={(e) => setEmploymentType(e.target.value as "full_time" | "part_time")} className={FIELD}>
              <option value="full_time">Full-time</option>
              <option value="part_time">Part-time</option>
            </select>
          </Labeled>
          <Labeled label="Hire date" hint="Starts the 3-month (add time-off credits) and 1-year (reset) alerts. Empty = today.">
            <input aria-label="Hire date" type="date" value={hiredOn} onChange={(e) => setHiredOn(e.target.value)} className={FIELD} />
          </Labeled>
        </div>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-4 text-sm">
          <input aria-label="Time off enabled" type="checkbox" checked={timeOffEnabled} onChange={(e) => setTimeOffEnabled(e.target.checked)} className="mt-1 h-4 w-4" />
          <span>
            <span className="block font-medium text-gray-700">Time off is turned on for this VP</span>
            <span className="text-xs text-gray-500">Turn it off and this VP can no longer request time off from their dashboard (what they already filed stays).</span>
          </span>
        </label>

        {clientIds.length === 0 && (
          <div className="rounded-xl border p-4">
            <div className="mb-3 text-sm font-medium text-gray-700">Schedule</div>
            <ScheduleEditor
              value={{ scheduleType, workDays, shiftStart, shiftEnd, weeklyHours }}
              onChange={(p) => {
                if (p.scheduleType !== undefined) setScheduleType(p.scheduleType);
                if (p.workDays !== undefined) setWorkDays(p.workDays);
                if (p.shiftStart !== undefined) setShiftStart(p.shiftStart);
                if (p.shiftEnd !== undefined) setShiftEnd(p.shiftEnd);
                if (p.weeklyHours !== undefined) setWeeklyHours(p.weeklyHours);
              }}
            />
            <p className="mt-3 text-xs text-gray-500">Choose a client below to set a schedule for each client instead.</p>
          </div>
        )}

        <div className="rounded-xl border p-4">
          <div className="mb-3 text-sm font-medium text-gray-700">Clients</div>
          <SearchPicker noun="clients" options={clients.map((c) => ({ id: c.id, label: c.name }))} selected={clientIds} onChange={setClientIds} />
          {clientIds.length > 0 && (
            <div className="mt-4 space-y-4 border-t border-slate-100 pt-3">
              <div className="text-xs text-gray-500">Each client has its own date of hire and schedule for this VP.</div>
              {clientIds.map((cid) => {
                const cfg = cfgOf(cid);
                const name = clients.find((c) => c.id === cid)?.name ?? "Client";
                return (
                  <div key={cid} className="rounded-xl bg-slate-50 p-4" role="group" aria-label={`${name} schedule`}>
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <span className="min-w-0 truncate text-sm font-semibold text-gray-800">{name}</span>
                      <label className="flex shrink-0 items-center gap-2 text-xs text-gray-600">
                        Date of hire
                        <input aria-label={`Date of hire for ${name}`} type="date" required value={cfg.hiredOn} onChange={(e) => setCfg(cid, { hiredOn: e.target.value })} className="w-40 rounded-lg bg-white px-3 py-2 text-sm outline-none ring-1 ring-slate-200 transition focus:ring-2 focus:ring-blue-500" />
                      </label>
                    </div>
                    <ScheduleEditor value={cfg} onChange={(p) => setCfg(cid, p)} />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {editing && (
          <Labeled label="Status" hint="Paused and offboarded VPs disappear from the list and their dashboard link stops working.">
            <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className={FIELD}>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="offboarded">Offboarded</option>
            </select>
          </Labeled>
        )}

        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

        <button type="submit" disabled={pending || !fullName.trim() || !email.trim()} className="w-full cursor-pointer rounded-lg bg-blue-600 py-3 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-300">
          {pending ? "Saving..." : editing ? "Save changes" : "Add VP"}
        </button>
      </form>
    </dialog>
  );
}
