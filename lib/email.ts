// Sends email. Email must never break the action that triggered it, so failures are logged and swallowed.
//
// Two transports, picked by environment variables:
//   1. SMTP (Gmail / Google Workspace)  -> when SMTP_USER and SMTP_PASS are set.
//        SMTP_USER   mailbox that sends, e.g. team@hirevp.us
//        SMTP_PASS   Google "App Password" (16 characters; needs 2-Step Verification). NOT the normal password.
//        SMTP_HOST   optional, default smtp.gmail.com
//        SMTP_PORT   optional, default 465 (SSL). 587 uses STARTTLS.
//        EMAIL_FROM  optional, default "HireVP <SMTP_USER>". Gmail replaces the address with SMTP_USER unless the
//                    address is added as a "Send mail as" alias, so keep it equal to SMTP_USER.
//   2. Resend HTTP API                  -> when RESEND_API_KEY and EMAIL_FROM are set (and SMTP is not).
// With neither configured it only logs.

import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";

export type Mail = { to: string | string[]; subject: string; text: string; html?: string };

let smtp: Transporter | null = null;
let smtpKey = "";

// One transporter per server instance; rebuilt only if the settings change.
function smtpTransport(): Transporter | null {
  const user = process.env.SMTP_USER?.trim();
  // Google shows App Passwords as "abcd efgh ijkl mnop"; the spaces are not part of the password.
  const pass = process.env.SMTP_PASS?.replace(/\s+/g, "");
  if (!user || !pass) return null;
  const host = process.env.SMTP_HOST?.trim() || "smtp.gmail.com";
  const port = Number(process.env.SMTP_PORT) || 465;
  const key = `${host}|${port}|${user}|${pass}`; // kept only in memory, never logged
  if (!smtp || smtpKey !== key) {
    smtp = nodemailer.createTransport({
      host,
      port,
      secure: port === 465, // 465 = implicit TLS; 587 upgrades with STARTTLS (required below)
      requireTLS: port !== 465,
      auth: { user, pass },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    smtpKey = key;
  }
  return smtp;
}

async function sendViaSmtp(transport: Transporter, to: string[], mail: Mail): Promise<boolean> {
  const user = process.env.SMTP_USER!.trim();
  const from = process.env.EMAIL_FROM?.trim() || `HireVP <${user}>`;
  try {
    const info = await transport.sendMail({ from, to, subject: mail.subject, text: mail.text, ...(mail.html ? { html: mail.html } : {}) });
    if (info.rejected.length > 0) console.error("Email rejected for:", info.rejected.length, "recipient(s)");
    return info.accepted.length > 0;
  } catch (error) {
    // Never log the password; the error message from nodemailer does not contain it.
    console.error("Email failed (SMTP):", error instanceof Error ? error.message : error);
    return false;
  }
}

async function sendViaResend(key: string, from: string, to: string[], mail: Mail): Promise<boolean> {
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

export async function sendEmail(mail: Mail): Promise<boolean> {
  const to = (Array.isArray(mail.to) ? mail.to : [mail.to]).map((x) => x.trim()).filter(Boolean);
  if (to.length === 0) return false;

  const transport = smtpTransport();
  if (transport) return sendViaSmtp(transport, to, mail);

  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) {
    console.warn(`Email not sent (set SMTP_USER + SMTP_PASS, or RESEND_API_KEY + EMAIL_FROM): "${mail.subject}" -> ${to.length} recipient(s)`);
    return false;
  }
  return sendViaResend(key, from, to, mail);
}

// Comma-separated addresses from an environment variable
export const listFromEnv = (name: string) =>
  String(process.env[name] ?? "").split(",").map((x) => x.trim()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
