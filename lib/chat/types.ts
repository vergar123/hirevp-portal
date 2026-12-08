// Shared by the chat route (server) and the chat widget (browser). No server-only imports here.

export type ChatActorKind = "admin" | "vp" | "client";
export type ChatMe = { kind: ChatActorKind; id: string; name: string };
export type ChatOther = { kind: ChatActorKind | "announcement"; id: string | null; name: string; photo_path?: string | null; last_seen?: string | null };

// One person's reaction to a message (one per person per message)
export type ChatReaction = { e: string; k: ChatActorKind; i: string; n: string };

export type ChatMessage = {
  id: string;
  seq: number;
  sender_kind: ChatActorKind;
  sender_id: string;
  sender_name: string;
  body: string | null;
  has_image: boolean;
  created_at: string;
  edited_at: string | null;
  deleted: boolean;
  reactions: ChatReaction[];
};

export type ChatConversation = {
  id: string;
  kind: "vp_admin" | "client_admin" | "vp_client" | "announcement";
  last_at: string | null;
  other: ChatOther;
  last: { sender_kind: ChatActorKind; sender_name: string; body: string | null; has_image: boolean; deleted: boolean; created_at: string; mine: boolean } | null;
  unread: number;
};

export type ChatInit = { me: ChatMe; conversations: ChatConversation[]; inbox: string; announce: string | null; now: string };

// Someone is online while their dashboard is open in a visible tab (it checks in about every 25 seconds)
export const ONLINE_WINDOW_MS = 70_000;
export type ChatMessagesResult = { messages: ChatMessage[]; has_more: boolean; other_read_seq: number; recipient_reads: number[] | null };
export type ChatContact = ChatOther;

export const CHAT_MAX_CHARS = 4000;

// The reactions offered (the first six are shown right away, "+" opens the rest). Checked again by the route.
export const QUICK_REACTIONS = ["\u2764\uFE0F", "\u{1F606}", "\u{1F62E}", "\u{1F622}", "\u{1F621}", "\u{1F44D}"];
export const MORE_REACTIONS = ["\u{1F64F}", "\u{1F44F}", "\u{1F525}", "\u{1F389}", "\u{1F4AF}", "\u2705", "\u{1F602}", "\u{1F60D}", "\u{1F60A}", "\u{1F914}", "\u{1F62D}", "\u{1F44E}", "\u{1F64C}", "\u{1F4AA}", "\u{1F440}", "\u{1F62C}", "\u{1F605}", "\u{1F973}"];
export const ALL_REACTIONS = new Set([...QUICK_REACTIONS, ...MORE_REACTIONS]);
export const LIKE = "\u{1F44D}";
