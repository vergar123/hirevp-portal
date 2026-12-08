"use client";

import { useEffect, useRef, useState } from "react";
import { MORE_REACTIONS, QUICK_REACTIONS, type ChatReaction } from "@/lib/chat/types";
import { PlusIcon } from "./chat-ui";

// Messenger-style picker: the six quick reactions grow when you hover them, "+" opens more.
export function ReactionPicker({ current, onPick, onClose, align, below, shift }: { current: string | null; onPick: (emoji: string) => void; onClose: () => void; align: "left" | "right"; below: boolean; shift: number }) {
  const [more, setMore] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const down = (e: MouseEvent | TouchEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", down);
    document.addEventListener("touchstart", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("touchstart", down); document.removeEventListener("keydown", key); };
  }, [onClose]);

  const btn = (emoji: string) => (
    <button
      key={emoji} type="button" onClick={() => onPick(emoji)} aria-label={`React ${emoji}`} aria-pressed={current === emoji}
      className={`cursor-pointer rounded-full text-[26px] leading-none transition-transform duration-150 hover:scale-125 focus-visible:scale-125 ${current === emoji ? "bg-blue-100 p-1 ring-2 ring-blue-400" : "p-1"}`}
    >{emoji}</button>
  );

  return (
    <div ref={ref} role="dialog" aria-label="Pick a reaction" style={{ transform: `translateX(${shift}px)` }} className={`absolute z-20 ${below ? "top-full mt-1" : "bottom-full mb-1"} ${align === "right" ? "right-0" : "left-0"}`}>
      {more ? (
        <div className="grid w-60 grid-cols-6 gap-1 rounded-2xl bg-white p-2 shadow-xl ring-1 ring-slate-200">
          {[...QUICK_REACTIONS, ...MORE_REACTIONS].map((e) => btn(e))}
        </div>
      ) : (
        <div className="flex items-center gap-1 rounded-full bg-white px-2 py-1.5 shadow-xl ring-1 ring-slate-200">
          {QUICK_REACTIONS.map((e) => btn(e))}
          <button type="button" onClick={() => setMore(true)} aria-label="More reactions" title="More" className="ml-0.5 cursor-pointer rounded-full bg-slate-100 p-1.5 text-gray-600 transition hover:bg-slate-200"><PlusIcon className="h-4 w-4" /></button>
        </div>
      )}
    </div>
  );
}

// The little badges under a message: emoji + count, yours is highlighted; click to add / remove yours
export function ReactionBadges({ reactions, meKind, meId, onToggle, mine }: { reactions: ChatReaction[]; meKind: string; meId: string; onToggle: (emoji: string) => void; mine: boolean }) {
  if (reactions.length === 0) return null;
  const groups = new Map<string, ChatReaction[]>();
  for (const r of reactions) groups.set(r.e, [...(groups.get(r.e) ?? []), r]);
  return (
    <div className={`relative z-10 -mt-2 mb-1 flex flex-wrap gap-1 px-1.5 ${mine ? "justify-end" : "justify-start"}`}>
      {[...groups.entries()].map(([emoji, list]) => {
        const you = list.some((r) => r.k === meKind && r.i === meId);
        const names = list.map((r) => (r.k === meKind && r.i === meId ? "You" : r.n)).join(", ");
        return (
          <button
            key={emoji} type="button" onClick={() => onToggle(emoji)} title={names} aria-label={`${emoji} ${list.length}: ${names}`} aria-pressed={you}
            className={`flex cursor-pointer items-center gap-0.5 rounded-full px-1.5 py-0.5 text-xs shadow-sm ring-2 ring-white transition hover:scale-110 ${you ? "bg-blue-100 text-blue-800" : "bg-slate-100 text-gray-700"}`}
          >
            <span className="text-[15px] leading-none">{emoji}</span>
            {list.length > 1 && <span className="font-medium">{list.length}</span>}
          </button>
        );
      })}
    </div>
  );
}
