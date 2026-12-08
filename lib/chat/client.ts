// Browser side helpers of the chat widget.
import type { ChatActorKind } from "./types";

export type ChatViewer = { as: ChatActorKind; token: string | null };

export class ChatClientError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// Talks to /api/chat. `file` makes it a multipart request (a picture in a message).
export async function chatApi<T>(viewer: ChatViewer, action: string, payload: Record<string, unknown> = {}, file?: File | null): Promise<T> {
  let init: RequestInit;
  if (file) {
    const form = new FormData();
    form.set("as", viewer.as);
    if (viewer.token) form.set("token", viewer.token);
    form.set("action", action);
    for (const [k, v] of Object.entries(payload)) if (v !== undefined && v !== null) form.set(k, String(v));
    form.set("file", file);
    init = { method: "POST", body: form };
  } else {
    init = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ as: viewer.as, token: viewer.token, action, ...payload }) };
  }
  let res: Response;
  try {
    res = await fetch("/api/chat", { ...init, cache: "no-store" });
  } catch {
    throw new ChatClientError("You seem to be offline. Check your connection.", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ChatClientError(typeof data?.error === "string" ? data.error : "Something went wrong. Please try again.", res.status);
  return data as T;
}

// Where the picture of a person is served from (each kind of viewer has its own checked route); null = show initials
export function avatarUrl(viewer: ChatViewer, kind: ChatActorKind | "announcement", id: string | null, photoPath?: string | null): string | null {
  if (viewer.as === "vp") {
    if (kind === "client" && id) return `/vp/${viewer.token}/logo/${id}`;
    if (kind === "vp") return `/vp/${viewer.token}/photo`;
  } else if (viewer.as === "client") {
    if (kind === "vp" && id) return `/c/${viewer.token}/photo/${id}`;
    if (kind === "client") return `/c/${viewer.token}/logo`;
  } else if (photoPath && (kind === "vp" || kind === "client")) {
    return `/admin/files/${photoPath}`;
  }
  return null;
}

export function messageImageUrl(viewer: ChatViewer, messageId: string): string {
  return viewer.as === "vp" ? `/vp/${viewer.token}/chat-image/${messageId}` : viewer.as === "client" ? `/c/${viewer.token}/chat-image/${messageId}` : `/admin/chat-image/${messageId}`;
}
