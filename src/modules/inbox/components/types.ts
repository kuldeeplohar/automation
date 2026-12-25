import type { ActionResult } from "@/shared/result";

export interface ConversationItem {
  id: string;
  accountId: string;
  platform: "FACEBOOK" | "INSTAGRAM";
  contactId: string;
  contactName: string;
  lastPreview: string;
  lastMessageAt: string;
  unread: number;
  status: "OPEN" | "CLOSED";
  windowMsLeft: number;
  optedOut: boolean;
  pausedUntil: string | null;
  tags: string[];
}

export interface MessageItem {
  id: string;
  direction: "IN" | "OUT";
  kind: string;
  body: string;
  status: string;
  sentBy: string;
  error: string | null;
  createdAt: string;
}

export interface InboxActions {
  thread: (conversationId: string) => Promise<ActionResult<{ conversation: ConversationItem; messages: MessageItem[] }>>;
  send: (input: { conversationId: string; text: string; useHumanAgentTag: boolean }) => Promise<ActionResult<undefined>>;
  takeover: (contactId: string, hours: number) => Promise<ActionResult<undefined>>;
  setTags: (contactId: string, tags: string[]) => Promise<ActionResult<undefined>>;
  setStatus: (conversationId: string, status: "OPEN" | "CLOSED") => Promise<ActionResult<undefined>>;
}
