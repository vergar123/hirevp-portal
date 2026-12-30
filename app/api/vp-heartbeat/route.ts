import { isMobileRequest } from "@/lib/device";
import { isPlausibleToken } from "@/lib/token";
import { isLinkError, vpRpc } from "@/lib/vp-api";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

// "The portal tab is still open" signal from a VP's desktop browser (every ~30 s). The database decides what it means:
// it keeps the clocked-in session alive, or ends it at the last signal if the tab was closed for 2+ minutes, or carries on after a pause.
// A phone or tablet never counts as "the tab is open".
export async function POST(req: Request) {
  try {
    if (req.headers.get("sec-fetch-site") === "cross-site") return json({ error: "Not allowed." }, 403);
    const origin = req.headers.get("origin");
    if (origin && new URL(origin).host !== req.headers.get("host")) return json({ error: "Not allowed." }, 403);
    if (isMobileRequest(req.headers)) return json({ state: "ignored", resumed: false });

    const body = (await req.json().catch(() => ({}))) as { token?: unknown };
    const token = typeof body.token === "string" ? body.token : "";
    if (!isPlausibleToken(token)) return json({ error: "Invalid link." }, 401);
    const r = await vpRpc<{ state: "working" | "idle"; resumed: boolean }>("vp_heartbeat", { p_token: token });
    return json(r);
  } catch (e) {
    if (isLinkError(e)) return json({ error: "Invalid link." }, 401);
    console.error("Heartbeat failed:", e);
    return json({ error: "Something went wrong." }, 500);
  }
}
