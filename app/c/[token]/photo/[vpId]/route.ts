import { getStore } from "@/lib/files";
import { isPlausibleToken } from "@/lib/token";
import { isUuid } from "@/lib/validation";
import { vpRpc } from "@/lib/vp-api";
import type { ClientOverview } from "@/lib/client-api";

// A VP's photo, only for a VP who currently works for the client whose link this is.
export async function GET(_req: Request, { params }: { params: Promise<{ token: string; vpId: string }> }) {
  const { token, vpId } = await params;
  if (!isPlausibleToken(token) || !isUuid(vpId)) return new Response("Not found", { status: 404 });
  try {
    const overview = await vpRpc<ClientOverview>("client_overview", { p_token: token });
    const key = overview.vps.find((v) => v.id === vpId)?.photo_path;
    const file = key ? await getStore().get(key) : null;
    if (!file) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(file.bytes), {
      headers: { "Content-Type": file.contentType, "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
