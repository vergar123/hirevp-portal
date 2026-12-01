// VP dashboard links. A link is 32 random bytes (256 bits). The database only ever stores its SHA-256
// hash (used to check a visitor) plus an AES-256-GCM encrypted copy (so an admin can copy the link
// again). Server-side only: never import this from a client component.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export const newToken = () => randomBytes(32).toString("base64url"); // 43 characters
export const hashToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

// Cheap shape check so junk never reaches the database
export const isPlausibleToken = (token: string) => /^[A-Za-z0-9_-]{20,200}$/.test(token);

function key(): Buffer {
  const raw = process.env.TOKEN_ENCRYPTION_KEY;
  if (!raw) throw new Error("TOKEN_ENCRYPTION_KEY is not set (see the README).");
  const k = Buffer.from(raw, "base64");
  if (k.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY must be 32 random bytes, base64 encoded.");
  return k;
}

export function encryptToken(token: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((b) => b.toString("base64url")).join(".");
}

// null when the blob is damaged or the key changed
export function decryptToken(blob: string | null | undefined): string | null {
  try {
    const [iv, tag, body] = String(blob).split(".").map((p) => Buffer.from(p, "base64url"));
    if (!iv || !tag || !body) return null;
    const decipher = createDecipheriv("aes-256-gcm", key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
