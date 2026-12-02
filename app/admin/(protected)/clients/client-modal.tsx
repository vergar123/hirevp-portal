"use client";

import { MAX_IMAGE_BYTES, MAX_IMAGE_MB } from "@/lib/upload-limits";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { saveClientAction } from "./client-actions";
import { SearchPicker } from "@/app/_components/search-picker";
import { BriefcaseIcon, BuildingIcon, CameraIcon, MailIcon, PhoneIcon, XIcon } from "../icons";

type VpOption = { id: string; full_name: string };

export type ClientModalInitial = {
  id: string;
  contactName: string;
  companyName: string;
  contactEmail: string;
  contactPhone: string;
  vpIds: string[];
  logoUrl: string | null;
};

type Props = {
  open: boolean; // driven by the URL (?new=1 or ?edit=ID), so the page decides
  closeHref: string; // where to go when the modal closes
  vps: VpOption[];
  initial?: ClientModalInitial; // present = edit mode
};

const FIELD =
  "w-full rounded-lg bg-slate-100 py-3 pl-10 pr-3 text-sm outline-none transition focus:bg-white focus:ring-2 focus:ring-blue-500";

function IconField({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500">
        {icon}
      </span>
      {children}
    </div>
  );
}

export function ClientModal({ open, closeHref, vps, initial }: Props) {
  const router = useRouter();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [contactName, setContactName] = useState(initial?.contactName ?? "");
  const [companyName, setCompanyName] = useState(initial?.companyName ?? "");
  const [contactEmail, setContactEmail] = useState(initial?.contactEmail ?? "");
  const [contactPhone, setContactPhone] = useState(initial?.contactPhone ?? "");
  const [selected, setSelected] = useState<string[]>(initial?.vpIds ?? []);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(initial?.logoUrl ?? null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const editing = Boolean(initial);

  // Keep the native dialog in step with the URL-driven `open` flag
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        const data = new FormData();
        if (initial?.id) data.set("id", initial.id);
        data.set("contactName", contactName);
        data.set("companyName", companyName);
        data.set("contactEmail", contactEmail);
        data.set("contactPhone", contactPhone);
        selected.forEach((v) => data.append("vpIds", v));
        if (logoFile) data.set("logo", logoFile);
        if (removeLogo) data.set("removeLogo", "1");
        const result = await saveClientAction(data);
        if (result.error) {
          setError(result.error);
          return;
        }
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
      onClose={() => {
        if (open) router.replace(closeHref); // Esc key
      }}
      onCancel={(e) => {
        if (pending) e.preventDefault(); // don't allow Esc mid-save
      }}
      className="m-auto w-full max-w-lg rounded-2xl p-0 shadow-xl backdrop:bg-black/50"
    >
      <form onSubmit={handleSubmit} className="space-y-5 p-6">
        <div className="flex items-start justify-between">
          <h2 id={titleId} className="text-lg font-semibold">
            {editing ? "Edit client" : "Add new client"}
          </h2>
          <button
            type="button"
            aria-label="Close"
            disabled={pending}
            onClick={() => router.replace(closeHref)}
            className="cursor-pointer rounded-lg p-1 text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <XIcon className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-hidden rounded-xl border">
          <div className="flex items-center gap-4 p-4">
            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                aria-label="Choose a logo"
                title="Choose a logo (JPG, PNG or WebP)"
                onClick={() => fileInput.current?.click()}
                className="group relative flex h-16 w-16 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl border bg-white text-gray-500 transition hover:border-blue-500"
              >
                {logoPreview && !removeLogo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoPreview} alt="" className="h-full w-full object-cover" />
                ) : (
                  <BriefcaseIcon className="h-7 w-7" />
                )}
                <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-white opacity-0 transition group-hover:opacity-100">
                  <CameraIcon className="h-5 w-5" />
                </span>
              </button>
              {(logoPreview && !removeLogo) && (
                <button type="button" onClick={() => { setRemoveLogo(true); setLogoFile(null); }} className="cursor-pointer text-xs text-red-600 hover:underline">Remove</button>
              )}
              <input
                ref={fileInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  if (f && f.size > MAX_IMAGE_BYTES) {
                    e.target.value = "";
                    setError(`That image is too large (${MAX_IMAGE_MB} MB at most). Choose a smaller one.`);
                    return;
                  }
                  setLogoFile(f);
                  setRemoveLogo(false);
                  if (f) setLogoPreview(URL.createObjectURL(f));
                }}
              />
            </div>
            <input
              autoFocus
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              maxLength={200}
              placeholder="Client"
              aria-label="Client name"
              className="w-full rounded-lg bg-slate-100 px-3 py-3 text-sm outline-none transition focus:bg-white focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="space-y-3 border-t p-4">
            <IconField icon={<BuildingIcon className="h-4 w-4" />}>
              <input
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                maxLength={200}
                required
                placeholder="Company *"
                aria-label="Company"
                className={FIELD}
              />
            </IconField>
            <IconField icon={<MailIcon className="h-4 w-4" />}>
              <input
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                maxLength={254}
                placeholder="client@company.com"
                aria-label="Email"
                className={FIELD}
              />
            </IconField>
            <IconField icon={<PhoneIcon className="h-4 w-4" />}>
              <input
                type="tel"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                maxLength={30}
                placeholder="+1 (555) 123-4567"
                aria-label="Phone"
                className={FIELD}
              />
            </IconField>
          </div>

          <div className="space-y-3 border-t p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-600">Virtual professionals</h3>
            <SearchPicker noun="VPs" options={vps.map((v) => ({ id: v.id, label: v.full_name }))} selected={selected} onChange={setSelected} />
          </div>
        </div>

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={pending || companyName.trim() === ""}
          className="w-full cursor-pointer rounded-lg bg-blue-600 py-3 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-300"
        >
          {pending ? "Saving..." : editing ? "Save changes" : "Add client"}
        </button>
      </form>
    </dialog>
  );
}
