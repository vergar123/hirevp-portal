import { getStore } from "@/lib/files";
import { isPlausibleToken } from "@/lib/token";
import { isUuid } from "@/lib/validation";
import { vpRpc, type VpOverview } from "@/lib/vp-api";

// A client's logo, only for a VP who is assigned to that client.
export async function GET(_req: Request, { params }: { params: Promise<{ token: string; clientId: string }> }) {
  const { token, clientId } = await params;
  if (!isPlausibleToken(token) || !isUuid(clientId)) return new Response("Not found", { status: 404 });
  try {
    const overview = await vpRpc<VpOverview>("vp_overview", { p_token: token });
    const key = overview.clients.find((c) => c.id === clientId)?.logo_path;
    const file = key ? await getStore().get(key) : null;
    if (!file) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        "Content-Type": file.contentType,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
