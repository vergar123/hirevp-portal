// GIF search for the chat (GIPHY). The API key stays on the server. The browser never gets a GIPHY address to fetch:
// it sends a GIF *id*; the server asks GIPHY for that id, downloads the GIF itself and keeps it as a normal chat picture.
import { MAX_IMAGE_BYTES } from "@/lib/upload-limits";
import { ChatApiError } from "./server";

export type GifResult = { id: string; title: string; preview: string; width: number; height: number };

const API = "https://api.giphy.com/v1/gifs";
const ID_RE = /^[A-Za-z0-9]{5,40}$/;
const MEDIA_HOST = /^(media\d*|i)\.giphy\.com$/;

function key(): string {
  const k = process.env.GIPHY_API_KEY;
  if (!k) throw new ChatApiError("GIF search is not set up yet. Ask VP Care.", 503);
  return k;
}

async function giphy(path: string, params: Record<string, string>): Promise<{ data?: unknown }> {
  const url = new URL(`${API}${path}`);
  url.searchParams.set("api_key", key());
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(8000), cache: "no-store" });
  } catch {
    throw new ChatApiError("Could not reach the GIF service. Try again.", 502);
  }
  if (res.status === 429) throw new ChatApiError("Too many GIF searches. Wait a moment and try again.", 429);
  if (!res.ok) throw new ChatApiError("The GIF service is not available right now.", 502);
  return (await res.json().catch(() => ({}))) as { data?: unknown };
}

type Raw = { id?: unknown; title?: unknown; images?: Record<string, { url?: unknown; width?: unknown; height?: unknown } | undefined> };

// an empty search shows what is trending. Rated PG: this is a workplace chat.
export async function searchGifs(q: string): Promise<GifResult[]> {
  const term = q.trim().slice(0, 50);
  const r = term ? await giphy("/search", { q: term, limit: "24", rating: "pg", lang: "en" }) : await giphy("/trending", { limit: "24", rating: "pg" });
  const out: GifResult[] = [];
  for (const g of (Array.isArray(r.data) ? r.data : []) as Raw[]) {
    const img = g.images?.fixed_width ?? g.images?.fixed_width_small;
    if (typeof g.id !== "string" || !ID_RE.test(g.id) || typeof img?.url !== "string") continue;
    try {
      if (!MEDIA_HOST.test(new URL(img.url).hostname)) continue;
    } catch {
      continue;
    }
    out.push({ id: g.id, title: typeof g.title === "string" ? g.title.slice(0, 100) : "", preview: img.url, width: Number(img.width) || 200, height: Number(img.height) || 200 });
  }
  return out;
}

// the bytes of one GIF, by id (the address comes from GIPHY's own answer and must be on GIPHY's media hosts)
export async function fetchGif(id: string): Promise<Buffer> {
  if (!ID_RE.test(id)) throw new ChatApiError("GIF not found.", 404);
  const r = await giphy(`/${id}`, {});
  const g = r.data as Raw | undefined;
  const src = g?.images?.downsized?.url ?? g?.images?.fixed_width?.url ?? g?.images?.original?.url;
  if (typeof src !== "string") throw new ChatApiError("GIF not found.", 404);
  let u: URL;
  try {
    u = new URL(src);
  } catch {
    throw new ChatApiError("GIF not found.", 404);
  }
  if (u.protocol !== "https:" || !MEDIA_HOST.test(u.hostname)) throw new ChatApiError("GIF not found.", 404);
  let res: Response;
  try {
    res = await fetch(u, { signal: AbortSignal.timeout(10000), redirect: "error", cache: "no-store" });
  } catch {
    throw new ChatApiError("Could not load that GIF. Try again.", 502);
  }
  if (!res.ok || !res.body) throw new ChatApiError("Could not load that GIF. Try again.", 502);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += c.length;
    if (size > MAX_IMAGE_BYTES) throw new ChatApiError("That GIF is too large.", 422);
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
