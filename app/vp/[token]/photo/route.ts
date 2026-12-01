import { getStore } from "@/lib/files";
import { isPlausibleToken } from "@/lib/token";
import { vpRpc, type VpOverview } from "@/lib/vp-api";

const headers = (contentType: string) => ({
  "Content-Type": contentType,
  "Cache-Control": "private, max-age=300",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
});

// The VP's own photo. Allowed only with a valid link, and only the photo that belongs to that link.
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isPlausibleToken(token)) return new Response("Not found", { status: 404 });
  try {
    const overview = await vpRpc<VpOverview>("vp_overview", { p_token: token });
    const key = overview.vp.photo_path;
    const file = key ? await getStore().get(key) : null;
    if (!file) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(file.bytes), { headers: headers(file.contentType) });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
