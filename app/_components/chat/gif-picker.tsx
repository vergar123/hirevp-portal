"use client";
// GIF search popover for the chat composer (like Messenger): type to search, an empty box shows what is trending, click a GIF to send it.
import { useEffect, useRef, useState } from "react";
import { chatApi, type ChatViewer } from "@/lib/chat/client";

type Gif = { id: string; title: string; preview: string; width: number; height: number };

export function GifPicker({ viewer, onPick, onClose }: { viewer: ChatViewer; onPick: (gifId: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [gifs, setGifs] = useState<Gif[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // search 350 ms after the last key (a request per key press would burn the GIF service's rate limit)
  useEffect(() => {
    let stale = false;
    const t = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const r = await chatApi<{ gifs: Gif[] }>(viewer, "gif-search", { q });
        if (!stale) setGifs(r.gifs);
      } catch (e) {
        if (!stale) { setGifs([]); setError(e instanceof Error ? e.message : "Could not load GIFs."); }
      } finally {
        if (!stale) setLoading(false);
      }
    }, q ? 350 : 0);
    return () => { stale = true; clearTimeout(t); };
  }, [q, viewer]);

  useEffect(() => {
    const down = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [onClose]);

  // two columns, each GIF goes into the shorter one (a masonry grid)
  const cols: Gif[][] = [[], []];
  const heights = [0, 0];
  for (const g of gifs) {
    const i = heights[0] <= heights[1] ? 0 : 1;
    cols[i].push(g);
    heights[i] += g.height / Math.max(g.width, 1);
  }

  return (
    <div ref={box} role="dialog" aria-label="Choose a GIF" className="absolute bottom-full left-2 right-2 z-20 mb-2 flex max-h-[360px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
      <div className="p-2">
        <input
          autoFocus value={q} onChange={(e) => setQ(e.target.value)} maxLength={50} placeholder="Search GIFs" aria-label="Search GIFs"
          className="w-full rounded-full bg-slate-100 px-3.5 py-2 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-blue-500"
        />
      </div>
      <div className="min-h-[120px] flex-1 overflow-y-auto px-2 pb-2">
        {error ? (
          <p role="alert" className="p-4 text-center text-xs text-red-700">{error}</p>
        ) : loading && gifs.length === 0 ? (
          <p className="p-4 text-center text-xs text-gray-500">Loading...</p>
        ) : gifs.length === 0 ? (
          <p className="p-4 text-center text-xs text-gray-500">No GIFs found.</p>
        ) : (
          <div className="flex gap-1.5">
            {cols.map((col, ci) => (
              <div key={ci} className="flex min-w-0 flex-1 flex-col gap-1.5">
                {col.map((g) => (
                  <button key={g.id} type="button" onClick={() => onPick(g.id)} title={g.title} className="block cursor-pointer overflow-hidden rounded-lg bg-slate-100 transition hover:opacity-80 focus:outline-none focus:ring-2 focus:ring-blue-500">
                    {/* eslint-disable-next-line @next/next/no-img-element -- an external animated preview */}
                    <img src={g.preview} alt={g.title || "GIF"} width={g.width} height={g.height} loading="lazy" referrerPolicy="no-referrer" className="h-auto w-full" />
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
      <p className="border-t border-slate-100 px-3 py-1.5 text-right text-[10px] font-medium tracking-wide text-gray-400">Powered by GIPHY</p>
    </div>
  );
}
