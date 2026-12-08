"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { avatarUrl, chatApi, ChatClientError, type ChatViewer } from "@/lib/chat/client";
import type { ChatActorKind, ChatContact, ChatConversation, ChatInit } from "@/lib/chat/types";
import { Avatar, ChatIcon, CloseIcon, PlusIcon, listTime } from "./chat-ui";
import { ChatThread } from "./chat-thread";

type View = { name: "list" } | { name: "new" } | { name: "thread"; conv: Pick<ChatConversation, "id" | "kind" | "other"> };

const POLL_LIVE_MS = 30_000; // realtime is connected: a slow safety net
const POLL_OFFLINE_MS = 5_000; // realtime is not connected: poll quickly instead

const kindLabel = (k: ChatActorKind) => (k === "admin" ? "VP Care" : k === "vp" ? "VP" : "Client");

// The messenger-style chat: a round button in the corner that opens a small window.
export function ChatWidget({ as, token = null, helpText }: { as: ChatActorKind; token?: string | null; helpText?: string }) {
  const viewer = useMemo<ChatViewer>(() => ({ as, token }), [as, token]);
  const [data, setData] = useState<ChatInit | null>(null);
  const [gone, setGone] = useState(false); // the link is not valid: show nothing
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>({ name: "list" });
  const [live, setLive] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  // the realtime client; it opens no connection until a channel subscribes
  const [supabase] = useState<SupabaseClient | null>(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    return typeof window !== "undefined" && url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
  });
  const [search, setSearch] = useState("");
  const [contacts, setContacts] = useState<ChatContact[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadList = useCallback(async () => {
    try {
      const r = await chatApi<ChatInit>(viewer, "init");
      setData(r);
    } catch (e) {
      if (e instanceof ChatClientError && (e.status === 401 || e.status === 403)) setGone(true);
    }
  }, [viewer]);

  // soon-after refresh so a burst of pings causes one request
  const scheduleRefresh = useCallback(() => {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      void loadList();
      setRefreshKey((k) => k + 1);
    }, 250);
  }, [loadList]);

  useEffect(() => { const t = setTimeout(() => void loadList(), 0); return () => clearTimeout(t); }, [loadList]); // (from a timer: the effect itself sets no state)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  // real-time: our own inbox channel (a ping means "something changed", never the message itself)
  const inbox = data?.inbox;
  useEffect(() => {
    if (!inbox || !supabase) return;
    const ch = supabase.channel(inbox);
    ch.on("broadcast", { event: "ping" }, scheduleRefresh).subscribe((status) => setLive(status === "SUBSCRIBED"));
    return () => { void supabase.removeChannel(ch); };
  }, [inbox, supabase, scheduleRefresh]);

  // polling: slow when real-time is connected, fast when it is not; also right away when the tab comes back
  useEffect(() => {
    if (!data) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") scheduleRefresh(); }, live ? POLL_LIVE_MS : POLL_OFFLINE_MS);
    const onVisible = () => { if (document.visibilityState === "visible") scheduleRefresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVisible); };
  }, [data, live, scheduleRefresh]);

  const unread = data?.conversations.reduce((n, c) => n + c.unread, 0) ?? 0;
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, "");
    document.title = unread > 0 ? `(${unread}) ${base}` : base;
    return () => { document.title = base; };
  }, [unread]);

  async function showNew() {
    setView({ name: "new" });
    setSearch("");
    setNotice(null);
    try { setContacts(await chatApi<ChatContact[]>(viewer, "contacts")); } catch { setContacts([]); setNotice("Could not load the contacts."); }
  }
  async function startWith(c: ChatContact) {
    setNotice(null);
    try {
      const r = await chatApi<{ conv: string }>(viewer, "open", { otherKind: c.kind, otherId: c.id });
      const existing = data?.conversations.find((x) => x.id === r.conv);
      setView({ name: "thread", conv: existing ?? { id: r.conv, kind: c.kind === "admin" ? (viewer.as === "vp" ? "vp_admin" : "client_admin") : c.kind === "vp" ? (viewer.as === "admin" ? "vp_admin" : "vp_client") : viewer.as === "admin" ? "client_admin" : "vp_client", other: c } });
    } catch (e) {
      setNotice(e instanceof ChatClientError ? e.message : "Could not start the chat.");
    }
  }

  if (gone) return null;
  const q = search.trim().toLowerCase();
  const convs = (data?.conversations ?? []).filter((c) => !q || c.other.name.toLowerCase().includes(q));
  const people = (contacts ?? []).filter((c) => !q || c.name.toLowerCase().includes(q));
  const panel = "fixed inset-0 z-50 flex flex-col bg-white sm:inset-auto sm:bottom-24 sm:right-5 sm:h-[34rem] sm:max-h-[calc(100vh-7rem)] sm:w-[22rem] sm:rounded-2xl sm:shadow-2xl sm:ring-1 sm:ring-slate-200";

  return (
    <>
      {open && (
        <section role="dialog" aria-label="Messages" className={panel}>
          {view.name === "thread" && data ? (
            <ChatThread
              viewer={viewer} me={data.me} conv={view.conv} supabase={supabase} refreshKey={refreshKey}
              onBack={() => { setView({ name: "list" }); void loadList(); }} onClose={() => setOpen(false)} onChanged={scheduleRefresh}
            />
          ) : (
            <>
              <header className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
                <h2 className="flex-1 text-base font-semibold">{view.name === "new" ? "New message" : "Messages"}</h2>
                {view.name === "list" ? (
                  <button type="button" onClick={showNew} aria-label="New message" title="New message" className="cursor-pointer rounded-full p-1.5 text-blue-600 transition hover:bg-blue-600 hover:text-white"><PlusIcon className="h-5 w-5" /></button>
                ) : (
                  <button type="button" onClick={() => setView({ name: "list" })} className="cursor-pointer rounded-full px-3 py-1 text-xs font-medium text-blue-700 hover:bg-blue-600 hover:text-white">Back</button>
                )}
                <button type="button" onClick={() => setOpen(false)} aria-label="Close messages" className="cursor-pointer rounded-full p-1.5 text-gray-500 transition hover:bg-slate-100"><CloseIcon className="h-5 w-5" /></button>
              </header>
              <div className="px-3 pt-2.5">
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={view.name === "new" ? "Search people" : "Search messages"} aria-label="Search" className="w-full rounded-full bg-slate-100 px-4 py-2 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-blue-500" />
              </div>
              {notice && <p role="alert" className="mx-3 mt-2 rounded-lg bg-red-50 px-3 py-1.5 text-xs text-red-700">{notice}</p>}
              <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
                {view.name === "list" ? (
                  !data ? (
                    <p className="py-10 text-center text-sm text-gray-400">Loading...</p>
                  ) : convs.length === 0 ? (
                    <div className="px-6 py-10 text-center text-sm text-gray-500">
                      {q ? "No chats match." : (<><p>No messages yet.</p><p className="mt-1">{helpText ?? "Need help? Message VP Care and we will sort it out."}</p></>)}
                      {!q && <button type="button" onClick={showNew} className="mt-4 cursor-pointer rounded-full bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">Start a chat</button>}
                    </div>
                  ) : (
                    convs.map((c) => (
                      <button key={c.id} type="button" onClick={() => setView({ name: "thread", conv: c })} className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-slate-100">
                        <Avatar name={c.other.name} src={avatarUrl(viewer, c.other.kind, c.other.id, c.other.photo_path)} brand={c.other.kind === "admin"} size={44} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline gap-2">
                            <span className={`truncate text-sm ${c.unread ? "font-semibold" : "font-medium"}`}>{c.other.name}</span>
                            {c.last && <span className="ml-auto shrink-0 text-[11px] text-gray-400">{listTime(c.last.created_at)}</span>}
                          </span>
                          <span className="flex items-center gap-2">
                            <span className={`truncate text-xs ${c.unread ? "font-semibold text-gray-900" : "text-gray-500"}`}>
                              {c.last ? (c.last.deleted ? "Message deleted" : `${c.last.mine ? "You: " : ""}${c.last.body ?? (c.last.has_image ? "Sent a picture" : "")}`) : ""}
                            </span>
                            {c.unread > 0 && <span className="ml-auto shrink-0 rounded-full bg-blue-600 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white" aria-label={`${c.unread} unread`}>{c.unread > 99 ? "99+" : c.unread}</span>}
                          </span>
                        </span>
                      </button>
                    ))
                  )
                ) : !contacts ? (
                  <p className="py-10 text-center text-sm text-gray-400">Loading...</p>
                ) : people.length === 0 ? (
                  <p className="px-6 py-10 text-center text-sm text-gray-500">{q ? "No one matches." : "There is no one to message yet."}</p>
                ) : (
                  people.map((c) => (
                    <button key={`${c.kind}-${c.id ?? "admin"}`} type="button" onClick={() => startWith(c)} className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-slate-100">
                      <Avatar name={c.name} src={avatarUrl(viewer, c.kind, c.id, c.photo_path)} brand={c.kind === "admin"} size={40} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{c.name}</span>
                        <span className="block text-xs text-gray-500">{kindLabel(c.kind)}</span>
                      </span>
                    </button>
                  ))
                )}
              </div>
            </>
          )}
        </section>
      )}

      <button
        type="button" aria-label={open ? "Close messages" : unread ? `Open messages, ${unread} unread` : "Open messages"} aria-expanded={open}
        onClick={() => { setOpen((o) => !o); setView((v) => (v.name === "thread" ? v : { name: "list" })); }}
        className={`fixed bottom-5 right-5 z-50 flex h-14 w-14 cursor-pointer items-center justify-center rounded-full bg-blue-600 text-white shadow-lg transition hover:bg-blue-700 ${open ? "max-sm:hidden" : ""}`}
      >
        {open ? <CloseIcon className="h-6 w-6" /> : <ChatIcon className="h-6 w-6" />}
        {!open && unread > 0 && <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-600 px-1.5 py-0.5 text-center text-[11px] font-bold leading-none text-white ring-2 ring-white">{unread > 99 ? "99+" : unread}</span>}
      </button>
    </>
  );
}
