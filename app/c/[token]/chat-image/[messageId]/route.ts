import { parseActor, serveChatImage } from "@/lib/chat/server";

export async function GET(_req: Request, { params }: { params: Promise<{ token: string; messageId: string }> }) {
  const { token, messageId } = await params;
  try {
    return await serveChatImage(parseActor("client", token), messageId);
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
