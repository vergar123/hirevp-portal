"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { avatarUrl, chatApi, ChatClientError, messageImageUrl, type ChatViewer } from "@/lib/chat/client";
import { CHAT_MAX_CHARS, LIKE, ONLINE_WINDOW_MS, type ChatConversation, type ChatMe, type ChatMessage, type ChatMessagesResult } from "@/lib/chat/types";
import { MAX_IMAGE_MB } from "@/lib/upload-limits";
import { Avatar, AnnouncementAvatar, chatName, BackIcon, CloseIcon, GifIcon, ImageIcon, PencilIcon, SendIcon, SmileIcon, TrashIcon, dayLabel, presenceText, sameDay, timeLabel } from "./chat-ui";
import { GifPicker } from "./gif-picker";
import { ReactionBadges, ReactionPicker } from "./reactions";

const GROUP_GAP_MS = 5 * 60_000;
const errText = (e: unknown) => (e instanceof ChatClientError ? e.message : "Something went wrong. Please try again.");

// Turns web addresses in a message into links (only http/https, opened safely)
function linkify(text: string, mine: boolean): ReactNode[] {
  return text.split(/(https?:\/\/[^\s<]+)/g).map((part, i) =>
    i % 2 === 1 ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow" className={`underline underline-offset-2 ${mine ? "text-white" : "text-blue-700"}`}>{part}</a>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    )
  );
}

export function ChatThread({
  viewer, me, conv, nowMs, supabase, refreshKey, onBack, onClose, onChanged,
}: {
  viewer: ChatViewer;
  me: ChatMe;
  conv: Pick<ChatConversation, "id" | "kind" | "other">;
  nowMs: number; // the server's "now", for Online / Last seen
  supabase: SupabaseClient | null;
  refreshKey: number; // bumped by the widget when a ping or a poll says "something changed"
  onBack: () => void;
  onClose: () => void;
  onChanged: () => void; // tell the widget to refresh the list (unread counts, last message)
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [gifOpen, setGifOpen] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [otherRead, setOtherRead] = useState(0);
  const [recipientReads, setRecipientReads] = useState<number[] | null>(null);
  const [picker, setPicker] = useState<{ id: string; below: boolean; shift: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState<{ id: string; text: string; saving: boolean } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [typing, setTyping] = useState<Record<string, { name: string; until: number }>>({});
  const [newBelow, setNewBelow] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true); // the reader is at the bottom: new messages scroll into view
  const restore = useRef<number | null>(null); // scroll height before older messages were added
  const lastRead = useRef(0);
  const ids = useRef(new Set<string>()); // ids on screen, to tell which fetched messages are new
  const channel = useRef<RealtimeChannel | null>(null);
  const channelLive = useRef(false);
  const lastTypingSent = useRef(0);
  const typingIdle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const convId = conv.id;

  const isMine = useCallback((m: ChatMessage) => m.sender_kind === me.kind && m.sender_id === me.id, [me.kind, me.id]);

  // ---- loading and refreshing
  const merge = useCallback((fetched: ChatMessage[]) => {
    setMessages((prev) => {
      if (fetched.length === 0) return prev;
      const oldest = fetched[0].seq;
      return [...prev.filter((m) => m.seq < oldest), ...fetched];
    });
  }, []);

  const fetchLatest = useCallback(async (initial: boolean) => {
    try {
      const r = await chatApi<ChatMessagesResult>(viewer, "messages", { conv: convId });
      if (initial) { setHasMore(r.has_more); setMessages(r.messages); stick.current = true; }
      else {
        const known = ids.current;
        if (!stick.current && r.messages.some((m) => !known.has(m.id) && !(m.sender_kind === me.kind && m.sender_id === me.id))) setNewBelow(true);
        merge(r.messages);
      }
      setOtherRead(r.other_read_seq);
      setRecipientReads(r.recipient_reads ?? null);
      setError(null);
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, [viewer, convId, merge, me.kind, me.id]);

  // (started from a timer so the effect itself sets no state)
  useEffect(() => { const t = setTimeout(() => void fetchLatest(true), 0); return () => clearTimeout(t); }, [fetchLatest]);
  useEffect(() => {
    if (refreshKey === 0) return;
    const t = setTimeout(() => void fetchLatest(false), 0);
    return () => clearTimeout(t);
  }, [refreshKey, fetchLatest]);

  async function loadEarlier() {
    const first = messages[0];
    if (!first) return;
    try {
      const r = await chatApi<ChatMessagesResult>(viewer, "messages", { conv: convId, before: first.seq });
      restore.current = listRef.current?.scrollHeight ?? null;
      setMessages((prev) => [...r.messages, ...prev.filter((m) => m.seq >= first.seq)]);
      setHasMore(r.has_more);
    } catch (e) {
      setError(errText(e));
    }
  }

  useEffect(() => { ids.current = new Set(messages.map((m) => m.id)); }, [messages]);

  // ---- scrolling
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (restore.current !== null) { el.scrollTop += el.scrollHeight - restore.current; restore.current = null; return; }
    if (stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, typing, preview]);

  function onScroll() {
    const el = listRef.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (stick.current) setNewBelow(false);
  }
  function toBottom() {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    stick.current = true;
    setNewBelow(false);
  }

  // ---- "read" marks (the other side sees "Seen")
  useEffect(() => {
    const newest = messages.reduce((n, m) => (!isMine(m) && m.seq > n ? m.seq : n), 0);
    if (newest > lastRead.current && document.visibilityState === "visible") {
      lastRead.current = newest;
      chatApi(viewer, "read", { conv: convId, seq: newest }).then(onChanged).catch(() => { lastRead.current = 0; });
    }
  }, [messages, isMine, viewer, convId, onChanged]);

  // ---- typing indicator (browser to browser; carries only a name)
  useEffect(() => {
    if (!supabase) return;
    const ch = supabase.channel(`chat-typing:${convId}`, { config: { broadcast: { self: false } } });
    ch.on("broadcast", { event: "typing" }, ({ payload }) => {
      const key = String(payload?.key ?? "");
      if (!key) return;
      setTyping((t) => {
        const next = { ...t };
        if (payload?.typing) next[key] = { name: String(payload?.name ?? "Someone").slice(0, 60), until: Date.now() + 5000 };
        else delete next[key];
        return next;
      });
    }).subscribe((status) => { channelLive.current = status === "SUBSCRIBED"; });
    channel.current = ch;
    return () => { channelLive.current = false; channel.current = null; void supabase.removeChannel(ch); };
  }, [supabase, convId]);

  const typingCount = Object.keys(typing).length;
  useEffect(() => {
    if (typingCount === 0) return;
    const t = setInterval(() => setTyping((cur) => Object.fromEntries(Object.entries(cur).filter(([, v]) => v.until > Date.now()))), 1000);
    return () => clearInterval(t);
  }, [typingCount]);

  const sendTyping = useCallback((on: boolean) => {
    if (!channelLive.current || !channel.current) return;
    void channel.current.send({ type: "broadcast", event: "typing", payload: { key: `${me.kind}:${me.id}`, name: me.name.split(" ")[0], typing: on } });
  }, [me.kind, me.id, me.name]);

  function onDraft(value: string) {
    setDraft(value.slice(0, CHAT_MAX_CHARS));
    const now = Date.now();
    if (value.trim() && now - lastTypingSent.current > 2500) { lastTypingSent.current = now; sendTyping(true); }
    if (typingIdle.current) clearTimeout(typingIdle.current);
    typingIdle.current = setTimeout(() => { lastTypingSent.current = 0; sendTyping(false); }, 3000);
  }
  useEffect(() => () => { if (typingIdle.current) clearTimeout(typingIdle.current); }, []);

  // ---- picture (button, paste or drag and drop)
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  function pick(f: File | null) {
    setError(null);
    if (!f) { setFile(null); setPreview(null); return; }
    if (!f.type.startsWith("image/")) { setError("Only pictures can be attached."); return; }
    if (f.size > MAX_IMAGE_MB * 1024 * 1024) { setError(`That picture is too large (${MAX_IMAGE_MB} MB at most).`); return; }
    setFile(f);
    setPreview(URL.createObjectURL(f));
    inputRef.current?.focus();
  }
  function onPaste(e: ClipboardEvent) {
    const img = [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
    if (img) { e.preventDefault(); pick(img); }
  }
  function onDrop(e: DragEvent) {
    const img = [...e.dataTransfer.files].find((f) => f.type.startsWith("image/"));
    if (img) { e.preventDefault(); pick(img); }
  }

  // ---- send / edit / delete
  async function send(override?: string) {
    const text = (override ?? draft).trim();
    const attached = override ? null : file;
    if ((!text && !attached) || sending) return;
    setSending(true);
    setError(null);
    try {
      const r = await chatApi<{ message: ChatMessage }>(viewer, "send", { conv: convId, body: text }, attached);
      stick.current = true;
      setMessages((prev) => (prev.some((m) => m.id === r.message.id) ? prev : [...prev, r.message]));
      setDraft("");
      pick(null);
      lastTypingSent.current = 0;
      sendTyping(false);
      onChanged();
      if (inputRef.current) inputRef.current.style.height = "auto";
    } catch (e) {
      setError(errText(e));
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  }
  async function sendGif(gifId: string) {
    if (sending) return;
    setGifOpen(false);
    setSending(true);
    setError(null);
    try {
      const r = await chatApi<{ message: ChatMessage }>(viewer, "gif-send", { conv: convId, gif: gifId });
      stick.current = true;
      setMessages((prev) => (prev.some((m) => m.id === r.message.id) ? prev : [...prev, r.message]));
      onChanged();
    } catch (e) {
      setError(errText(e));
    } finally {
      setSending(false);
    }
  }
  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
  }

  // where the picker opens: above the message (below when near the top), nudged so it never leaves the chat window
  function pickerSpot(id: string, mine: boolean, button: HTMLElement) {
    const list = listRef.current?.getBoundingClientRect();
    const row = button.closest(".group")?.querySelector<HTMLElement>(".relative")?.getBoundingClientRect() ?? button.getBoundingClientRect();
    if (!list) return { id, below: false, shift: 0 };
    const W = 320;
    const leftEdge = mine ? row.right - W : row.left;
    const shift = leftEdge < list.left + 8 ? list.left + 8 - leftEdge : leftEdge + W > list.right - 8 ? list.right - 8 - (leftEdge + W) : 0;
    return { id, below: row.top - list.top < 190, shift };
  }

  async function react(m: ChatMessage, emoji: string) {
    setPicker(null);
    const had = m.reactions.find((r) => r.k === me.kind && r.i === me.id)?.e;
    try {
      const r = await chatApi<{ message: ChatMessage }>(viewer, "react", { id: m.id, emoji: had === emoji ? "" : emoji });
      setMessages((prev) => prev.map((x) => (x.id === r.message.id ? r.message : x)));
    } catch (e) {
      setError(errText(e));
    }
  }

  async function saveEdit() {
    if (!editing || editing.saving) return;
    setEditing({ ...editing, saving: true });
    try {
      const r = await chatApi<{ message: ChatMessage }>(viewer, "edit", { id: editing.id, body: editing.text });
      setMessages((prev) => prev.map((m) => (m.id === r.message.id ? r.message : m)));
      setEditing(null);
      onChanged();
    } catch (e) {
      setError(errText(e));
      setEditing((cur) => (cur ? { ...cur, saving: false } : cur));
    }
  }
  async function confirmDelete(id: string) {
    setDeleting(null);
    try {
      await chatApi(viewer, "delete", { id });
      setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, deleted: true, body: null, has_image: false } : m)));
      onChanged();
    } catch (e) {
      setError(errText(e));
    }
  }

  // ---- display helpers
  const isAnn = conv.kind === "announcement";
  const readOnly = isAnn && me.kind !== "admin"; // VPs only read announcements (and react)
  const otherOnline = !!conv.other.last_seen && nowMs - new Date(conv.other.last_seen).getTime() < ONLINE_WINDOW_MS;
  const subtitle = isAnn ? (readOnly ? "From HireVP" : "Active Virtual Professional(s)") : presenceText(otherOnline, conv.other.last_seen, nowMs);
  const lastMineSeq = messages.reduce((n, m) => (isMine(m) && !m.deleted && m.seq > n ? m.seq : n), 0);
  const canManage = (m: ChatMessage) => isMine(m) || (isAnn && me.kind === "admin"); // any admin can fix an announcement
  const newestSeq = messages.reduce((n, m) => (!m.deleted && m.seq > n ? m.seq : n), 0);
  const showSender = conv.kind !== "vp_client"; // admin chats: say which admin / who wrote it
  const typers = Object.values(typing);

  return (
    <div className="flex h-full min-h-0 flex-col" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <header className="flex items-center gap-2 border-b border-slate-200 px-3 py-2.5">
        <button type="button" onClick={onBack} aria-label="Back to messages" className="cursor-pointer rounded-full p-1.5 text-blue-600 transition hover:bg-blue-600 hover:text-white"><BackIcon className="h-5 w-5" /></button>
        {isAnn ? <AnnouncementAvatar size={36} /> : <Avatar name={conv.other.name} src={avatarUrl(viewer, conv.other.kind, conv.other.id, conv.other.photo_path)} brand={conv.other.kind === "admin"} size={36} online={otherOnline} />}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{chatName(conv.other)}</div>
          <div className={`truncate text-xs ${otherOnline && !isAnn ? "font-medium text-green-600" : "text-gray-500"}`}>{subtitle}</div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close chat" className="cursor-pointer rounded-full p-1.5 text-gray-500 transition hover:bg-slate-100"><CloseIcon className="h-5 w-5" /></button>
      </header>

      <div className="relative min-h-0 flex-1">
        <div ref={listRef} onScroll={onScroll} role="log" aria-live="polite" aria-label={`Conversation with ${chatName(conv.other)}`} className="h-full overflow-y-auto overscroll-contain px-3 py-3">
          {loading && <p className="py-8 text-center text-sm text-gray-400">Loading messages...</p>}
          {!loading && hasMore && (
            <div className="mb-3 text-center">
              <button type="button" onClick={loadEarlier} className="cursor-pointer rounded-full px-3 py-1 text-xs font-medium text-blue-700 transition hover:bg-blue-600 hover:text-white">Load earlier messages</button>
            </div>
          )}
          {!loading && messages.length === 0 && <p className="py-8 text-center text-sm text-gray-400">{isAnn ? "No announcements yet." : "No messages yet. Say hello!"}</p>}

          {messages.map((m, i) => {
            const prev = messages[i - 1];
            const next = messages[i + 1];
            const d = new Date(m.created_at);
            const newDay = !prev || !sameDay(new Date(prev.created_at), d);
            const mine = isMine(m);
            const sameAs = (o?: ChatMessage) => !!o && o.sender_kind === m.sender_kind && o.sender_id === m.sender_id;
            const first = newDay || !sameAs(prev) || d.getTime() - new Date(prev.created_at).getTime() > GROUP_GAP_MS;
            const last = !next || !sameDay(d, new Date(next.created_at)) || !sameAs(next) || new Date(next.created_at).getTime() - d.getTime() > GROUP_GAP_MS;
            const isEditing = editing?.id === m.id;
            const photo = conv.other.kind === m.sender_kind && conv.other.id === m.sender_id ? conv.other.photo_path : null;
            return (
              <Fragment key={m.id}>
                {newDay && <div className="my-3 text-center text-[11px] font-medium text-gray-400">{dayLabel(m.created_at)}</div>}
                <div className={`group flex items-end gap-2 ${mine ? "flex-row-reverse" : ""} ${first ? "mt-2" : "mt-0.5"}`}>
                  {!mine && (
                    <div className="w-7 shrink-0">
                      {last && <Avatar name={m.sender_name} src={avatarUrl(viewer, m.sender_kind, m.sender_id, photo)} size={28} />}
                    </div>
                  )}
                  <div className={`flex min-w-0 max-w-[80%] flex-col ${mine ? "items-end" : "items-start"}`}>
                    {!mine && first && showSender && <span className="mb-0.5 px-1 text-[11px] text-gray-500">{m.sender_kind === "admin" ? `${m.sender_name} · VP Care` : m.sender_name}</span>}
                    <div className={`relative flex items-center gap-1 ${mine ? "flex-row-reverse" : ""}`}>
                      {isEditing && editing ? (
                        <div className="w-64 max-w-full">
                          <textarea
                            autoFocus value={editing.text} maxLength={CHAT_MAX_CHARS} rows={2} aria-label="Edit message"
                            onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                            onKeyDown={(e) => { if (e.key === "Escape") setEditing(null); else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void saveEdit(); } }}
                            className="w-full resize-none rounded-xl bg-white px-3 py-2 text-sm text-gray-900 outline-none ring-2 ring-blue-500"
                          />
                          <div className="mt-1 flex justify-end gap-2 text-xs">
                            <button type="button" onClick={() => setEditing(null)} className="cursor-pointer rounded-md px-2 py-1 text-gray-600 hover:bg-slate-100">Cancel</button>
                            <button type="button" disabled={editing.saving || (!editing.text.trim() && !m.has_image)} onClick={saveEdit} className="cursor-pointer rounded-md bg-blue-600 px-2.5 py-1 font-medium text-white hover:bg-blue-700 disabled:opacity-50">{editing.saving ? "Saving..." : "Save"}</button>
                          </div>
                        </div>
                      ) : m.deleted ? (
                        <div className="rounded-2xl border border-slate-200 px-3 py-2 text-sm italic text-gray-400">Message deleted</div>
                      ) : (
                        <>
                          <div className={`overflow-hidden text-sm ${m.body === LIKE && !m.has_image ? "" : `rounded-2xl ${mine ? "bg-blue-600 text-white" : "bg-slate-100 text-gray-900"}`}`}>
                            {m.has_image && (
                              <button type="button" onClick={() => setLightbox(messageImageUrl(viewer, m.id))} aria-label="Open picture" className="block cursor-zoom-in">
                                {/* eslint-disable-next-line @next/next/no-img-element -- served by our own checked route */}
                                <img src={messageImageUrl(viewer, m.id)} alt="Picture in the message" loading="lazy" onLoad={() => { const el = listRef.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }} className="block max-h-56 min-h-16 min-w-24 max-w-full object-cover" />
                              </button>
                            )}
                            {m.body && (m.body === LIKE && !m.has_image ? <p className="px-1 text-4xl leading-none" aria-label="Like">{LIKE}</p> : <p className="whitespace-pre-wrap break-words px-3 py-2">{linkify(m.body, mine)}</p>)}
                          </div>
                          {deleting !== m.id && (
                            <span className="flex shrink-0 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                              <button type="button" onClick={(e) => setPicker(picker?.id === m.id ? null : pickerSpot(m.id, mine, e.currentTarget))} aria-label="React to message" aria-expanded={picker?.id === m.id} title="React" className="cursor-pointer rounded-full p-1 text-gray-400 hover:bg-slate-100 hover:text-amber-500"><SmileIcon className="h-4 w-4" /></button>
                              {canManage(m) && (
                                <>
                                  <button type="button" onClick={() => setEditing({ id: m.id, text: m.body ?? "", saving: false })} aria-label="Edit message" title="Edit" className="cursor-pointer rounded-full p-1 text-gray-400 hover:bg-slate-100 hover:text-blue-600"><PencilIcon className="h-3.5 w-3.5" /></button>
                                  <button type="button" onClick={() => setDeleting(m.id)} aria-label="Delete message" title="Delete" className="cursor-pointer rounded-full p-1 text-gray-400 hover:bg-slate-100 hover:text-red-600"><TrashIcon className="h-3.5 w-3.5" /></button>
                                </>
                              )}
                            </span>
                          )}
                          {picker?.id === m.id && <ReactionPicker below={picker.below} shift={picker.shift} align={mine ? "right" : "left"} current={m.reactions.find((r) => r.k === me.kind && r.i === me.id)?.e ?? null} onPick={(e) => void react(m, e)} onClose={() => setPicker((cur) => (cur?.id === m.id ? null : cur))} />}
                          {deleting === m.id && (
                            <span className="flex shrink-0 items-center gap-1 text-xs">
                              <button type="button" onClick={() => confirmDelete(m.id)} className="cursor-pointer rounded-md bg-red-600 px-2 py-1 font-medium text-white hover:bg-red-700">Delete</button>
                              <button type="button" onClick={() => setDeleting(null)} className="cursor-pointer rounded-md px-2 py-1 text-gray-600 hover:bg-slate-100">Keep</button>
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    {!m.deleted && <ReactionBadges reactions={m.reactions} meKind={me.kind} meId={me.id} mine={mine} onToggle={(e) => void react(m, e)} />}
                    {last && (
                      <span className="mt-0.5 px-1 text-[11px] text-gray-400">
                        {timeLabel(m.created_at)}{m.edited_at && !m.deleted ? " · Edited" : ""}{mine && !isAnn && m.seq === lastMineSeq && otherRead >= m.seq ? " · Seen" : ""}{isAnn && me.kind === "admin" && recipientReads && m.seq === newestSeq ? ` · Seen by ${recipientReads.filter((s) => s >= m.seq).length} of ${recipientReads.length} VPs` : ""}
                      </span>
                    )}
                  </div>
                </div>
              </Fragment>
            );
          })}

          {typers.length > 0 && (
            <div className="mt-2 flex items-center gap-2 px-1 text-xs text-gray-500" aria-live="polite">
              <span className="inline-flex gap-0.5 rounded-full bg-slate-100 px-2.5 py-2" aria-hidden>
                {[0, 150, 300].map((delay) => <span key={delay} style={{ animationDelay: `${delay}ms` }} className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400" />)}
              </span>
              {typers.map((t) => t.name).join(", ")} {typers.length > 1 ? "are" : "is"} typing...
            </div>
          )}
        </div>
        {newBelow && (
          <button type="button" onClick={toBottom} className="absolute bottom-2 left-1/2 -translate-x-1/2 cursor-pointer rounded-full bg-blue-600 px-3 py-1 text-xs font-medium text-white shadow-lg hover:bg-blue-700">New messages &darr;</button>
        )}
      </div>

      <footer className="relative border-t border-slate-200 p-2.5">
        {gifOpen && !readOnly && <GifPicker viewer={viewer} onPick={(id) => void sendGif(id)} onClose={() => setGifOpen(false)} />}
        {error && <p role="alert" className="mb-2 rounded-lg bg-red-50 px-3 py-1.5 text-xs text-red-700">{error}</p>}
        {readOnly ? (
          <p className="rounded-xl bg-slate-100 px-3 py-2.5 text-center text-xs text-gray-500">Only VP Care can post here. You can react to an announcement with the smiley next to it.</p>
        ) : (
          <>
        {preview && (
          <div className="mb-2 flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the chosen file */}
            <img src={preview} alt="Picture to send" className="h-14 w-14 rounded-lg object-cover" />
            <button type="button" onClick={() => pick(null)} className="cursor-pointer rounded-full p-1 text-gray-500 hover:bg-slate-100" aria-label="Remove picture"><CloseIcon className="h-4 w-4" /></button>
          </div>
        )}
        <div className="flex items-end gap-1.5">
          <label className="cursor-pointer rounded-full p-2 text-blue-600 transition hover:bg-blue-600 hover:text-white" title="Add a picture (or paste one)">
            <ImageIcon className="h-5 w-5" />
            <span className="sr-only">Add a picture</span>
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => { pick(e.target.files?.[0] ?? null); e.target.value = ""; }} />
          </label>
          <button type="button" onClick={() => setGifOpen((o) => !o)} aria-label="Choose a GIF" aria-expanded={gifOpen} title="Send a GIF" className={`cursor-pointer rounded-full p-2 transition ${gifOpen ? "bg-blue-600 text-white" : "text-blue-600 hover:bg-blue-600 hover:text-white"}`}>
            <GifIcon className="h-5 w-5" />
          </button>
          <textarea
            ref={inputRef} value={draft} rows={1} maxLength={CHAT_MAX_CHARS} placeholder={isAnn ? "Write an announcement for all active VPs..." : "Type a message..."} aria-label="Message"
            onChange={(e) => { onDraft(e.target.value); e.target.style.height = "auto"; e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`; }}
            onKeyDown={onKey} onPaste={onPaste}
            className="max-h-[120px] min-h-[38px] flex-1 resize-none rounded-2xl bg-slate-100 px-3.5 py-2 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-blue-500"
          />
          {draft.trim() || file || isAnn ? (
            <button type="button" onClick={() => void send()} disabled={sending || (!draft.trim() && !file)} aria-label="Send message" className="cursor-pointer rounded-full bg-blue-600 p-2.5 text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40">
              <SendIcon className="h-4 w-4" />
            </button>
          ) : (
            <button type="button" onClick={() => void send(LIKE)} disabled={sending} aria-label="Send a like" title="Send a like" className="cursor-pointer rounded-full p-1.5 text-[26px] leading-none transition hover:scale-110 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40">
              {LIKE}
            </button>
          )}
        </div>
          </>
        )}
      </footer>

      {lightbox && (
        <div role="dialog" aria-label="Picture" onClick={() => setLightbox(null)} onKeyDown={(e) => { if (e.key === "Escape") setLightbox(null); }} className="fixed inset-0 z-[60] flex cursor-zoom-out items-center justify-center bg-black/80 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- served by our own checked route */}
          <img src={lightbox} alt="Full size picture" className="max-h-full max-w-full rounded-lg" />
        </div>
      )}
    </div>
  );
}
