import { parseActor, serveChatImage } from "@/lib/chat/server";

export async function GET(_req: Request, { params }: { params: Promise<{ messageId: string }> }) {
  const { messageId } = await params;
  return serveChatImage(parseActor("admin", null), messageId);
}
