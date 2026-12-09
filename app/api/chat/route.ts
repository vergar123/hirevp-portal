import { after } from "next/server";
import { getStore, newChatImageKey, processChatImage } from "@/lib/files";
import { fetchGif, searchGifs } from "@/lib/chat/gifs";
import { isUuid } from "@/lib/validation";
import { ALL_REACTIONS, CHAT_MAX_CHARS, type ChatContact, type ChatInit, type ChatMessagesResult } from "@/lib/chat/types";
import { announceTopic, ChatApiError, chatRpc, inboxTopic, parseActor, publishPing, type ChatConvRef } from "@/lib/chat/server";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

// One endpoint for the chat widget. Who is asking is never trusted from the body alone: a VP / client link is checked by
// the database on every call, an admin is checked by the session cookie (done inside the database function).
export async function POST(req: Request) {
  try {
    // an admin is identified by a cookie, so refuse requests that another website made on their behalf
    if (req.headers.get("sec-fetch-site") === "cross-site") throw new ChatApiError("Not allowed.", 403);
    const origin = req.headers.get("origin");
    if (origin && new URL(origin).host !== req.headers.get("host")) throw new ChatApiError("Not allowed.", 403);

    const type = req.headers.get("content-type") ?? "";
    const form = type.startsWith("multipart/form-data") ? await req.formData() : null;
    const body: Record<string, unknown> = form ? Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")) : await req.json().catch(() => ({}));
    const actor = parseActor(body.as, body.token);
    const action = String(body.action ?? "");
    const conv = typeof body.conv === "string" && isUuid(body.conv) ? body.conv : null;
    const needConv = () => { if (!conv) throw new ChatApiError("Conversation not found.", 404); return conv; };
    const ping = (c: ChatConvRef, event: "message" | "edit" | "delete" | "read" | "react") => after(() => publishPing(c, event));

    switch (action) {
      case "init": {
        const r = await chatRpc<Omit<ChatInit, "inbox">>(actor, "chat_conversations", {});
        return json({ ...r, inbox: inboxTopic(actor.as, actor.as === "admin" ? null : r.me.id), announce: actor.as === "vp" ? announceTopic() : null } satisfies ChatInit);
      }
      case "contacts":
        return json(await chatRpc<ChatContact[]>(actor, "chat_contacts", {}));
      case "open": {
        const otherKind = String(body.otherKind ?? "");
        const otherId = typeof body.otherId === "string" && isUuid(body.otherId) ? body.otherId : null;
        if (!["admin", "vp", "client"].includes(otherKind) || (otherKind !== "admin" && !otherId)) throw new ChatApiError("Person not found.", 404);
        return json({ conv: await chatRpc<string>(actor, "chat_open", { p_other_kind: otherKind, p_other_id: otherId }) });
      }
      case "messages": {
        const before = body.before === undefined || body.before === null ? null : Number(body.before);
        if (before !== null && !Number.isSafeInteger(before)) throw new ChatApiError("Bad request.", 400);
        return json(await chatRpc<ChatMessagesResult>(actor, "chat_messages", { p_conv: needConv(), p_before: before, p_limit: 50 }));
      }
      case "send": {
        const text = String(body.body ?? "");
        if (text.length > CHAT_MAX_CHARS) throw new ChatApiError(`The message is too long (${CHAT_MAX_CHARS} characters at most).`, 422);
        const file = form?.get("file");
        let imageKey: string | null = null;
        if (file instanceof File && file.size > 0) {
          const processed = await processChatImage(Buffer.from(await file.arrayBuffer()));
          if (!processed.ok) throw new ChatApiError(processed.error, 422);
          imageKey = newChatImageKey(needConv());
          await getStore().put(imageKey, processed.bytes, "image/webp");
        }
        try {
          const r = await chatRpc<{ message: unknown; conversation: ChatConvRef }>(actor, "chat_send", { p_conv: needConv(), p_body: text, p_image_path: imageKey });
          ping(r.conversation, "message");
          return json(r);
        } catch (e) {
          if (imageKey) await getStore().remove(imageKey).catch(() => {}); // the message was refused: do not keep the picture
          throw e;
        }
      }
      case "gif-search": {
        await chatRpc(actor, "chat_conversations", {}); // only someone who can use the chat may search (the database checks who is asking)
        return json({ gifs: await searchGifs(String(body.q ?? "")) });
      }
      case "gif-send": {
        await chatRpc(actor, "chat_conversations", {});
        const c = needConv();
        const processed = await processChatImage(await fetchGif(String(body.gif ?? "")));
        if (!processed.ok) throw new ChatApiError(processed.error, 422);
        const imageKey = newChatImageKey(c);
        await getStore().put(imageKey, processed.bytes, "image/webp");
        try {
          const r = await chatRpc<{ message: unknown; conversation: ChatConvRef }>(actor, "chat_send", { p_conv: c, p_body: "", p_image_path: imageKey });
          ping(r.conversation, "message");
          return json(r);
        } catch (e) {
          await getStore().remove(imageKey).catch(() => {});
          throw e;
        }
      }
      case "edit": {
        const id = typeof body.id === "string" && isUuid(body.id) ? body.id : null;
        if (!id) throw new ChatApiError("Message not found.", 404);
        if (String(body.body ?? "").length > CHAT_MAX_CHARS) throw new ChatApiError(`The message is too long (${CHAT_MAX_CHARS} characters at most).`, 422);
        const r = await chatRpc<{ message: unknown; conversation: ChatConvRef }>(actor, "chat_edit", { p_message_id: id, p_body: String(body.body ?? "") });
        ping(r.conversation, "edit");
        return json(r);
      }
      case "delete": {
        const id = typeof body.id === "string" && isUuid(body.id) ? body.id : null;
        if (!id) throw new ChatApiError("Message not found.", 404);
        const r = await chatRpc<{ image_path: string | null; conversation: ChatConvRef }>(actor, "chat_delete", { p_message_id: id });
        if (r.image_path) await getStore().remove(r.image_path).catch(() => {});
        ping(r.conversation, "delete");
        return json({ ok: true });
      }
      case "react": {
        const id = typeof body.id === "string" && isUuid(body.id) ? body.id : null;
        if (!id) throw new ChatApiError("Message not found.", 404);
        const emoji = String(body.emoji ?? "");
        if (emoji !== "" && !ALL_REACTIONS.has(emoji)) throw new ChatApiError("That reaction is not available.", 422);
        const r = await chatRpc<{ message: unknown; conversation: ChatConvRef }>(actor, "chat_react", { p_message_id: id, p_emoji: emoji });
        ping(r.conversation, "react");
        return json(r);
      }
      case "read": {
        const seq = Number(body.seq);
        if (!Number.isSafeInteger(seq) || seq < 0) throw new ChatApiError("Bad request.", 400);
        const r = await chatRpc<{ conversation: ChatConvRef }>(actor, "chat_mark_read", { p_conv: needConv(), p_seq: seq });
        ping(r.conversation, "read");
        return json({ ok: true });
      }
      default:
        throw new ChatApiError("Bad request.", 400);
    }
  } catch (e) {
    if (e instanceof ChatApiError) return json({ error: e.message }, e.status);
    console.error("chat route failed:", e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
}
