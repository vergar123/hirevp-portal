// Phone numbers are stored in international format (+639171234567). People type them in many ways,
// so this turns the common ones into that format, or explains what is missing.

// Dialing code by time zone, for numbers typed with a leading 0 (09171234567)
const DIAL_BY_TZ: Record<string, string> = {
  "Asia/Manila": "63",
  "Asia/Kolkata": "91",
  "Africa/Johannesburg": "27",
  "Europe/London": "44",
  "Australia/Sydney": "61",
  "America/Chicago": "1",
  "America/New_York": "1",
  "America/Los_Angeles": "1",
};

export type PhoneResult = { ok: true; value: string | null } | { ok: false; error: string };

export function normalizePhone(raw: string, timezone: string): PhoneResult {
  let s = String(raw ?? "").trim();
  if (!s) return { ok: true, value: null };
  s = s.replace(/[\s().-]/g, "");
  if (s.startsWith("00")) s = "+" + s.slice(2);
  if (!s.startsWith("+")) {
    const dial = DIAL_BY_TZ[timezone];
    if (s.startsWith("0") && dial) s = `+${dial}${s.slice(1)}`;
    else return { ok: false, error: "Start the phone number with the country code, like +639171234567." };
  }
  if (!/^\+[1-9][0-9]{7,14}$/.test(s)) return { ok: false, error: "That phone number doesn't look right (8 to 15 digits after the +)." };
  return { ok: true, value: s };
}

// +639171234567 -> "+63 917 123 4567" is not attempted: numbers differ too much per country. Shown as stored.
