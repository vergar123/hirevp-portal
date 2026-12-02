"use server";

import { revalidatePath } from "next/cache";
import { listFromEnv, sendEmail } from "@/lib/email";
import { isPlausibleToken } from "@/lib/token";
import { isUuid } from "@/lib/validation";
import { vpErrorMessage, vpRpc } from "@/lib/vp-api";
import type { ClientOverview } from "@/lib/client-api";

export type Result = { error: string | null };

const INVALID = "This link is no longer valid. Ask VP Care for a new one.";

type Decision = { id: string; vp_id: string; status: string; type_name: string; start_date: string; end_date: string; days: number; decided_by_name: string };

// A client approves or denies a time-off request of one of their VPs. The link is the credential; the name is only
// who clicked, and it is shown on the request ("Approved by Leigh Ojeda").
export async function decideLeaveAsClientAction(token: string, requestId: string, approve: boolean, name: string, note: string, payKind: string | null = null): Promise<Result> {
  if (!isPlausibleToken(token)) return { error: INVALID };
  if (!isUuid(requestId)) return { error: "Request not found." };
  const who = name.trim();
  if (!who || who.length > 100) return { error: "Please type your name (up to 100 characters)." };
  const text = note.trim().slice(0, 1000);
  if (payKind !== null && payKind !== "paid" && payKind !== "unpaid") return { error: "Choose Paid or Unpaid." };
  try {
    const d = await vpRpc<Decision>("client_decide_leave", { p_token: token, p_request_id: requestId, p_approve: approve === true, p_name: who, p_note: text, p_pay_kind: payKind });

    // Tell the VP and VP Care. Best effort: a failed email never undoes the decision.
    try {
      const overview = await vpRpc<ClientOverview>("client_overview", { p_token: token });
      const vp = overview.vps.find((v) => v.id === d.vp_id);
      const range = d.start_date === d.end_date ? d.start_date : `${d.start_date} to ${d.end_date}`;
      const recipients = [...listFromEnv("LEAVE_NOTIFY_EMAILS"), vp?.email ?? ""].filter(Boolean);
      await sendEmail({
        to: [...new Set(recipients)],
        subject: `Time off ${d.status}: ${vp?.full_name ?? "VP"} (${range})`,
        text: `${who} (${overview.client.company_name}) ${d.status} ${vp?.full_name ?? "the VP"}'s ${d.type_name} request: ${d.days === 0.5 ? "half day" : `${d.days} day(s)`}, ${range}.${text ? `\n\nNote: ${text}` : ""}`,
      });
    } catch (e) {
      console.error("Decision email failed:", e);
    }

    revalidatePath(`/c/${token}`, "layout");
    return { error: null };
  } catch (e) {
    return { error: vpErrorMessage(e) };
  }
}

export async function markClientNotificationsReadAction(token: string): Promise<Result> {
  if (!isPlausibleToken(token)) return { error: INVALID };
  try {
    await vpRpc("client_mark_notifications_read", { p_token: token });
    revalidatePath(`/c/${token}`, "layout");
    return { error: null };
  } catch (e) {
    return { error: vpErrorMessage(e) };
  }
}
