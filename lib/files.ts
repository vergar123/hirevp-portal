// Files: VP photos, client logos and time-off attachments. Everything is private. Files are stored in
// a private Supabase Storage bucket (or, for local testing, a folder when FILE_STORE_DIR is set) and are
// only ever served through our own routes, which check who is asking first.
// Server-side only: the Supabase "service role" key is used here and must never reach the browser.

import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

export const BUCKET = "hirevp-files";
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENT_MB, MAX_IMAGE_BYTES, MAX_IMAGE_MB } from "./upload-limits";
export { MAX_ATTACHMENTS, MAX_ATTACHMENTS_TOTAL_BYTES, MAX_ATTACHMENTS_TOTAL_MB } from "./upload-limits";

export type FileStore = {
  put(key: string, bytes: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<{ bytes: Buffer; contentType: string } | null>;
  remove(key: string): Promise<void>;
};

function safeKey(key: string): string {
  if (!/^[A-Za-z0-9/_.-]+$/.test(key) || key.includes("..") || key.startsWith("/")) throw new Error("Invalid file key");
  return key;
}

function diskStore(dir: string): FileStore {
  const file = (key: string) => path.join(dir, safeKey(key));
  return {
    async put(key, bytes, contentType) {
      await mkdir(path.dirname(file(key)), { recursive: true });
      await writeFile(file(key), bytes);
      await writeFile(file(key) + ".type", contentType);
    },
    async get(key) {
      try {
        return { bytes: await readFile(file(key)), contentType: (await readFile(file(key) + ".type", "utf8")) || "application/octet-stream" };
      } catch {
        return null;
      }
    },
    async remove(key) {
      await rm(file(key), { force: true });
      await rm(file(key) + ".type", { force: true });
    },
  };
}

function supabaseStore(): FileStore {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error("File storage needs SUPABASE_SERVICE_ROLE_KEY (see the README).");
  const bucket = () => createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } }).storage.from(BUCKET);
  return {
    async put(key, bytes, contentType) {
      const { error } = await bucket().upload(safeKey(key), bytes, { contentType, upsert: false });
      if (error) throw new Error(`Upload failed: ${error.message}`);
    },
    async get(key) {
      const { data, error } = await bucket().download(safeKey(key));
      if (error || !data) return null;
      return { bytes: Buffer.from(await data.arrayBuffer()), contentType: data.type || "application/octet-stream" };
    },
    async remove(key) {
      await bucket().remove([safeKey(key)]);
    },
  };
}

export function getStore(): FileStore {
  return process.env.FILE_STORE_DIR ? diskStore(process.env.FILE_STORE_DIR) : supabaseStore();
}

/* --------------------------------- images --------------------------------- */

export type ImageResult = { ok: true; bytes: Buffer } | { ok: false; error: string };

// Photos and logos: checked by their real content (not the file name), resized, EXIF/GPS removed, saved as WebP
export async function processImage(input: Buffer): Promise<ImageResult> {
  if (input.length === 0) return { ok: false, error: "Choose an image file." };
  if (input.length > MAX_IMAGE_BYTES) return { ok: false, error: `That image is too large (${MAX_IMAGE_MB} MB at most). Choose a smaller one.` };
  try {
    const image = sharp(input, { limitInputPixels: 40_000_000, failOn: "error" });
    const meta = await image.metadata();
    if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format)) {
      return { ok: false, error: "Use a JPG, PNG or WebP image." };
    }
    const bytes = await image.rotate().resize(512, 512, { fit: "cover" }).webp({ quality: 82 }).toBuffer();
    return { ok: true, bytes };
  } catch {
    return { ok: false, error: "That image could not be read. Try another one." };
  }
}

// A picture inside a chat message: same real-content check, EXIF/GPS removed, but kept readable (up to 1600 px, not cropped)
export async function processChatImage(input: Buffer): Promise<ImageResult> {
  if (input.length === 0) return { ok: false, error: "Choose an image file." };
  if (input.length > MAX_IMAGE_BYTES) return { ok: false, error: `That image is too large (${MAX_IMAGE_MB} MB at most).` };
  try {
    // animated: true keeps every frame of a GIF / animated WebP (without it only the first frame is read and the picture does not move)
    const image = sharp(input, { limitInputPixels: 40_000_000, failOn: "error", animated: true });
    const meta = await image.metadata();
    if (!meta.format || !["jpeg", "png", "webp", "gif"].includes(meta.format)) return { ok: false, error: "Use a JPG, PNG, GIF or WebP image." };
    if ((meta.pages ?? 1) > 1) {
      if ((meta.pages ?? 1) > 300) return { ok: false, error: "That animation is too long. Choose a shorter one." };
      // an animation: smaller (width 600 px at most) so it stays light to send and to play; saved as an animated WebP
      const bytes = await image.resize({ width: 600, withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
      if (bytes.length > MAX_IMAGE_BYTES) return { ok: false, error: `That animation is too large (${MAX_IMAGE_MB} MB at most).` };
      return { ok: true, bytes };
    }
    const bytes = await image.rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    return { ok: true, bytes };
  } catch {
    return { ok: false, error: "That image could not be read. Try another one." };
  }
}

export const newChatImageKey = (conversationId: string) => `chat/${conversationId}/${randomBytes(12).toString("hex")}.webp`;

export const newImageKey = (kind: "vp" | "client", id: string) => `${kind}/${id}/${Date.now()}.webp`;

/* ------------------------------ leave attachments ------------------------------ */

const ATTACHMENT_TYPES: { mime: string; magic: number[]; ext?: string[] }[] = [
  { mime: "application/pdf", magic: [0x25, 0x50, 0x44, 0x46] },
  { mime: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
  { mime: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
  { mime: "application/msword", magic: [0xd0, 0xcf, 0x11, 0xe0], ext: [".doc"] },
  { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: [0x50, 0x4b, 0x03, 0x04], ext: [".docx"] },
];

export type AttachmentCheck = { ok: true; mime: string; name: string } | { ok: false; error: string };

export function checkAttachment(fileName: string, bytes: Buffer): AttachmentCheck {
  // no path parts, no odd characters, no ".." (the storage refuses keys containing it), and no leading dot
  const name = path.basename(String(fileName)).replace(/[^A-Za-z0-9._ -]/g, "_").replace(/\.{2,}/g, ".").replace(/^\.+/, "").slice(0, 100) || "file";
  if (bytes.length === 0) return { ok: false, error: `"${name}" is empty.` };
  if (bytes.length > MAX_ATTACHMENT_BYTES) return { ok: false, error: `"${name}" is larger than ${MAX_ATTACHMENT_MB} MB.` };
  const lower = name.toLowerCase();
  const isWebp = bytes.length > 12 && bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP";
  if (isWebp) return { ok: true, mime: "image/webp", name };
  for (const t of ATTACHMENT_TYPES) {
    if (t.magic.every((b, i) => bytes[i] === b)) {
      if (t.ext && !t.ext.some((e) => lower.endsWith(e))) continue; // a zip is only OK as .docx, an OLE file only as .doc
      return { ok: true, mime: t.mime, name };
    }
  }
  return { ok: false, error: `"${name}" is not an allowed file type (images, PDF, DOC, DOCX).` };
}

export const newAttachmentKey = (requestId: string, name: string) =>
  `leave/${requestId}/${randomBytes(8).toString("hex")}-${name.replace(/[^A-Za-z0-9._-]/g, "_").replace(/\.{2,}/g, ".")}`;
