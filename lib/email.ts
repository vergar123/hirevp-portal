// Sends email through Resend's HTTP API (no extra package). Email must never break the action that
// triggered it, so failures are logged and swallowed. With no RESEND_API_KEY it only logs.

export type Mail = { to: string | string[]; subject: string; text: string; html?: string };

export async function sendEmail(mail: Mail): Promise<boolean> {
  const to = (Array.isArray(mail.to) ? mail.to : [mail.to]).map((x) => x.trim()).filter(Boolean);
  if (to.length === 0) return false;
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) {
    console.warn(`Email not sent (RESEND_API_KEY / EMAIL_FROM not set): "${mail.subject}" -> ${to.length} recipient(s)`);
    return false;
  }
  try {
    const res = await fetch(process.env.RESEND_API_URL || "https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject: mail.subject, text: mail.text, ...(mail.html ? { html: mail.html } : {}) }),
    });
    if (!res.ok) {
      console.error("Email failed:", res.status, (await res.text()).slice(0, 200));
      return false;
    }
    return true;
  } catch (error) {
    console.error("Email failed:", error);
    return false;
  }
}

// Comma-separated addresses from an environment variable
export const listFromEnv = (name: string) =>
  String(process.env[name] ?? "").split(",").map((x) => x.trim()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
