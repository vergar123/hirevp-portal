import { adminSession } from "@/lib/admin-auth";
import { loadAlerts } from "@/lib/data";
import { isPlausibleToken } from "@/lib/token";
import { isLinkError, vpRpc } from "@/lib/vp-api";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

// "How many notifications need attention?" for the bell sound. Only a number is returned, never the notifications themselves.
// Admin: checked by the session cookie. VP / client: the database checks the link on every call.
export async function POST(req: Request) {
  try {
    if (req.headers.get("sec-fetch-site") === "cross-site") return json({ error: "Not allowed." }, 403);
    const origin = req.headers.get("origin");
    if (origin && new URL(origin).host !== req.headers.get("host")) return json({ error: "Not allowed." }, 403);

    const body = (await req.json().catch(() => ({}))) as { as?: unknown; token?: unknown };
    if (body.as === "admin") {
      if (!(await adminSession())) return json({ error: "Not signed in." }, 401);
      return json({ unread: (await loadAlerts()).filter((a) => !a.dismissed).length });
    }
    if (body.as === "vp" || body.as === "client") {
      const token = typeof body.token === "string" ? body.token : "";
      if (!isPlausibleToken(token)) return json({ error: "Invalid link." }, 401);
      const rows = await vpRpc<{ read: boolean }[]>(body.as === "vp" ? "vp_notifications" : "client_notifications", { p_token: token });
      return json({ unread: rows.filter((n) => !n.read).length });
    }
    return json({ error: "Bad request." }, 400);
  } catch (e) {
    if (isLinkError(e)) return json({ error: "Invalid link." }, 401);
    console.error("Notification count failed:", e);
    return json({ error: "Something went wrong." }, 500);
  }
}
