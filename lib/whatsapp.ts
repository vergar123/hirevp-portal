// Builds WhatsApp "click to chat" links: https://wa.me/<number>?text=<message>
// The link only opens a chat with the text typed in. The admin still has to
// press Send, so nothing is ever sent automatically.

export function whatsappDigits(rawPhone: string): string | null {
  const digits = String(rawPhone ?? "").replace(/\D/g, "");
  // International format only: 8-15 digits, and country codes never start with 0
  // (a local number like 0917... would open the wrong chat, so reject it)
  if (digits.length < 8 || digits.length > 15 || digits.startsWith("0")) return null;
  return digits;
}

export function whatsappUrl(rawPhone: string, message: string): string | null {
  const digits = whatsappDigits(rawPhone);
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function formatMinutes(total: number): string {
  const m = Math.max(0, Math.round(total));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r}m`;
  return r === 0 ? `${h}h` : `${h}h ${r}m`;
}

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || "there";
}

export function overdueMessage(fullName: string, shift: string): string {
  return `Hi ${firstName(fullName)}, this is HireVP VP Care. Your shift was scheduled to start at ${shift}, and we don't see a clock-in yet. Is everything okay? Please clock in when you can, or let us know if you need help.`;
}

export function lateMessage(fullName: string, shift: string, lateMinutes: number): string {
  return `Hi ${firstName(fullName)}, this is HireVP VP Care. We noticed your clock-in was ${formatMinutes(lateMinutes)} after your ${shift} start time. Is everything okay? Please let us know if there is anything we can help with.`;
}

export function staleMessage(fullName: string, since: string): string {
  return `Hi ${firstName(fullName)}, this is HireVP VP Care. We see a clock-in at ${since} but no clock-out recorded. Could you let us know when you finished, so we can fix your time log?`;
}
