// The public address of the portal, for links in emails and for the dashboard links admins copy.
import { headers } from "next/headers";

export async function appOrigin(): Promise<string> {
  // trim(): a value pasted into the Vercel dashboard can carry a trailing tab/space, which would break every link.
  const fixed = process.env.APP_URL?.trim().replace(/\/+$/, "");
  if (fixed && /^https?:\/\/[^\s/]+$/i.test(fixed)) return fixed;
  if (fixed) console.warn("APP_URL is ignored: it must look like https://your-domain (no path, no spaces)");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
