// Server side of the chat: who is asking, the database calls, and the "something happened" pings.
// Server-side only (it uses the encryption key and the admin session).
//
// How the real-time part works, and why it is safe:
//  - Messages never travel through the realtime service. The database function stores them (after checking the
//    dashboard link or the admin session). Afterwards this server sends a tiny ping ("conversation X changed", no text)
//    to the inbox channels of the people in that conversation, and their browsers re-read through our API.
//  - An inbox channel name is an HMAC of the person's id with TOKEN_ENCRYPTION_KEY, so it cannot be guessed. A stranger
//    listening to a channel would only ever see an opaque id, never a message.
//  - If realtime is down or blocked, the widget falls back to polling, so chat keeps working (a few seconds slower).

import { createHmac } from "node:crypto";
import { createClient as createSupabase } from "@supabase/supabase-js";
import { createClient as createServerSupabase } from "@/lib/supabase/server";
import { isPlausibleToken } from "@/lib/token";
import { vpRpc, VpApiError } from "@/lib/vp-api";
import type { ChatActorKind } from "./types";

export class ChatApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const STATUS: Record<string, number> = { PT401: 401, PT403: 403, PT404: 404, PT409: 409, PT429: 429, "22023": 422, "42501": 403 };

export function parseActor(as: unknown, token: unknown): { as: ChatActorKind; token: string | null } {
  if (as === "admin") return { as, token: null };
  if (as === "vp" || as === "client") {
    if (typeof token !== "string" || !isPlausibleToken(token)) throw new ChatApiError("This link is not valid.", 401);
    return { as, token };
  }
  throw new ChatApiError("Bad request.", 400);
}

// One database call as the right person: an admin uses their session cookie, a VP/client uses the public key + their link.
export async function chatRpc<T>(actor: { as: ChatActorKind; token: string | null }, fn: string, args: Record<string, unknown>): Promise<T> {
  const full = { p_kind: actor.as, p_token: actor.token, ...args };
  try {
    if (actor.as === "admin") {
      const supabase = await createServerSupabase();
      const { data, error } = await supabase.rpc(fn, full);
      if (error) throw new VpApiError(error.message, error.code);
      return data as T;
    }
    return await vpRpc<T>(fn, full);
  } catch (e) {
    if (e instanceof VpApiError) {
      const status = STATUS[e.code ?? ""] ?? 500;
      if (status === 500) console.error(`chat ${fn} failed:`, e.code, e.message);
      throw new ChatApiError(status === 500 ? "Something went wrong. Please try again." : status === 401 ? "This link is not valid." : cap(e.message), status);
    }
    throw e;
  }
}
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? "" : ".") : "");

/* ------------------------------ real-time pings ------------------------------ */

function hmacKey(): Buffer {
  const raw = process.env.TOKEN_ENCRYPTION_KEY;
  if (!raw) throw new Error("TOKEN_ENCRYPTION_KEY is not set (see the README).");
  return Buffer.from(raw, "base64");
}

// The secret name of someone's inbox channel
export function inboxTopic(kind: ChatActorKind, id: string | null): string {
  return "chat-inbox:" + createHmac("sha256", hmacKey()).update(`${kind}:${id ?? "all"}`).digest("base64url").slice(0, 32);
}

// Announcements go to every VP, so they share one channel (the name is secret like the others)
export const announceTopic = () => inboxTopic("vp", "announcements");

export type ChatConvRef = { id: string; kind: string; vp_id: string | null; client_id: string | null };

// Who should hear about a change in this conversation
export function topicsFor(c: ChatConvRef): string[] {
  const t: string[] = [];
  if (c.kind === "announcement") return [announceTopic(), inboxTopic("admin", null)];
  if (c.vp_id) t.push(inboxTopic("vp", c.vp_id));
  if (c.client_id) t.push(inboxTopic("client", c.client_id));
  if (c.kind !== "vp_client") t.push(inboxTopic("admin", null));
  return t;
}

// Fire-and-forget (the caller runs it in after()): a failed ping is only a delay, the polling fallback catches up
export async function publishPing(c: ChatConvRef, event: "message" | "edit" | "delete" | "read" | "react"): Promise<void> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return;
    const supabase = createSupabase(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    await Promise.all(
      topicsFor(c).map(async (topic) => {
        const channel = supabase.channel(topic);
        try {
          await channel.httpSend("ping", { conv: c.id, event });
        } finally {
          void supabase.removeChannel(channel);
        }
      })
    );
  } catch (e) {
    console.error("chat ping failed:", e instanceof Error ? e.message : e);
  }
}

/* ------------------------------ image messages ------------------------------ */

// Streams the picture of a message, only to someone who takes part in that conversation
export async function serveChatImage(actor: { as: ChatActorKind; token: string | null }, messageId: string): Promise<Response> {
  const notFound = () => new Response("Not found", { status: 404 });
  try {
    const { isUuid } = await import("@/lib/validation");
    if (!isUuid(messageId)) return notFound();
    const key = await chatRpc<string | null>(actor, "chat_message_image", { p_message_id: messageId });
    const { getStore } = await import("@/lib/files");
    const file = key ? await getStore().get(key) : null;
    if (!file) return notFound();
    return new Response(new Uint8Array(file.bytes), {
      headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" },
    });
  } catch {
    return notFound();
  }
}
