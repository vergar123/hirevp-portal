// Shared by the chat route (server) and the chat widget (browser). No server-only imports here.

export type ChatActorKind = "admin" | "vp" | "client";
export type ChatMe = { kind: ChatActorKind; id: string; name: string };
export type ChatOther = { kind: ChatActorKind; id: string | null; name: string; photo_path?: string | null };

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
};

export type ChatConversation = {
  id: string;
  kind: "vp_admin" | "client_admin" | "vp_client";
  last_at: string | null;
  other: ChatOther;
  last: { sender_kind: ChatActorKind; sender_name: string; body: string | null; has_image: boolean; deleted: boolean; created_at: string; mine: boolean } | null;
  unread: number;
};

export type ChatInit = { me: ChatMe; conversations: ChatConversation[]; inbox: string };
export type ChatMessagesResult = { messages: ChatMessage[]; has_more: boolean; other_read_seq: number };
export type ChatContact = ChatOther;

export const CHAT_MAX_CHARS = 4000;
