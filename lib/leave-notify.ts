import { createClient } from "@supabase/supabase-js";
import { listFromEnv, sendEmail } from "./email";
import { decryptToken } from "./token";

// "A VP filed a leave" emails. Two kinds, each sent separately:
//  - VP Care (LEAVE_NOTIFY_EMAILS): a short note with the link to the admin Time off page.
//  - EACH client that works with the VP: its OWN email, with that client's dashboard link, so they can approve / deny.
// Email must never break the leave request: everything here is best effort and only logs on failure.

export type LeaveNotice = {
  origin: string; // https://hirevp-portal.vercel.app (no trailing slash)
  vpName: string;
  typeName: string;
  days: number;
  start: string; // YYYY-MM-DD
  end: string;
  note: string;
  clients: { id: string; company_name: string; contact_name: string | null; contact_email: string | null }[];
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const validEmail = (e: string | null | undefined): e is string => !!e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());

// The client's dashboard link. The token is stored encrypted (same as the admin's "copy link" button); it is read here on the SERVER with the
// service key and goes only into the email to that client's own contact address; it is never sent to the VP's browser.
async function clientDashboardUrls(origin: string, clientIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || clientIds.length === 0) return out;
  try {
    const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await sb.from("access_tokens").select("client_id, token_enc").in("client_id", clientIds).is("revoked_at", null);
    if (error) throw error;
    for (const row of data ?? []) {
      const token = decryptToken(row.token_enc ? String(row.token_enc) : null);
      if (token && row.client_id) out.set(String(row.client_id), `${origin}/c/${token}`);
    }
  } catch (e) {
    console.error("Could not load the client dashboard links for the leave email:", e);
  }
  return out;
}

export async function sendLeaveNotifications(n: LeaveNotice): Promise<void> {
  const range = n.start === n.end ? n.start : `${n.start} to ${n.end}`;
  const dayWord = n.days === 0.5 ? "half day" : `${n.days} day${n.days === 1 ? "" : "s"}`;
  const summary = `${n.vpName} asked for ${dayWord} of ${n.typeName}: ${range}.`;
  const noteText = n.note ? `\n\nNote from ${n.vpName}: ${n.note}` : "";

  // 1) VP Care
  await sendEmail({
    to: listFromEnv("LEAVE_NOTIFY_EMAILS"),
    subject: `Time off request: ${n.vpName} (${range})`,
    text: `${summary}${noteText}\n\nDecide here: ${n.origin}/admin/time-off`,
  });

  // 2) each client, with their own dashboard link
  const recipients = n.clients.filter((c) => validEmail(c.contact_email));
  const links = await clientDashboardUrls(n.origin, recipients.map((c) => c.id));
  for (const c of recipients) {
    const link = links.get(c.id) ?? null;
    if (!link) console.warn(`Leave email for client ${c.id} goes without a dashboard link (no active saved link).`);
    const hello = c.contact_name ? `Hi ${c.contact_name},` : "Hello,";
    const text =
      `${hello}\n\n${summary}${noteText}\n\n` +
      (link ? `Please review it on your HireVP dashboard and approve or deny it:\n${link}\n\nThis link is private to ${c.company_name}. Please do not forward it.` : `Please approve or deny it on your HireVP dashboard, or contact VP Care for your link.`) +
      `\n\nThank you,\nHireVP`;
    const html =
      `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#141414">` +
      `<img src="${esc(n.origin)}/hirevp-logo.png" alt="HireVP" height="36" style="margin-bottom:16px">` +
      `<p>${esc(hello)}</p><p><b>${esc(n.vpName)}</b> asked for <b>${esc(dayWord)}</b> of <b>${esc(n.typeName)}</b>: ${esc(range)}.</p>` +
      (n.note ? `<p style="background:#F1F1F1;padding:10px 12px;border-radius:8px">Note from ${esc(n.vpName)}: ${esc(n.note)}</p>` : "") +
      (link
        ? `<p><a href="${esc(link)}" style="display:inline-block;background:#0391FE;color:#fff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:10px">Review and decide</a></p>` +
          `<p style="font-size:12px;color:#555">This link is private to ${esc(c.company_name)}. Please do not forward it.</p>`
        : `<p>Please approve or deny it on your HireVP dashboard, or contact VP Care for your link.</p>`) +
      `<p>Thank you,<br>HireVP</p></div>`;
    await sendEmail({ to: c.contact_email as string, subject: `Time off request: ${n.vpName} (${range})`, text, html });
  }
}
