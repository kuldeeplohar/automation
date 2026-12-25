import type { Platform } from "@/modules/connections/domain/features";

export interface Contact {
  id: string;
  workspaceId: string;
  accountId: string;
  platform: Platform;
  scopedUserId: string;
  name: string | null;
  firstSeenAt: Date;
  lastInboundAt: Date | null;
  lastOutboundAt: Date | null;
  optedOut: boolean;
  optedOutAt: Date | null;
  /** A human replied: automation waits until this time. */
  automationPausedUntil: Date | null;
  /** When the "this chat is automated" notice was last sent. */
  disclosedAt: Date | null;
  tags: string[];
}

export type MessageDirection = "IN" | "OUT";
export type MessageKind = "TEXT" | "IMAGE" | "COMMENT" | "PRIVATE_REPLY" | "PUBLIC_REPLY";
export type MessageStatus = "RECEIVED" | "SENT" | "FAILED" | "BLOCKED";
export type MessageSender = "CONTACT" | "AUTOMATION" | "HUMAN";

export interface Message {
  id: string;
  workspaceId: string;
  accountId: string;
  conversationId: string;
  contactId: string;
  externalId: string | null;
  direction: MessageDirection;
  kind: MessageKind;
  body: string;
  status: MessageStatus;
  sentBy: MessageSender;
  error: string | null;
  /** Comments: the post/media and parent comment, and what has been sent in reply. */
  postId: string | null;
  parentId: string | null;
  privateReplySentAt: Date | null;
  publicReplySentAt: Date | null;
  createdAt: Date;
}

export interface Conversation {
  id: string;
  workspaceId: string;
  accountId: string;
  contactId: string;
  platform: Platform;
  lastMessageAt: Date;
  lastInboundAt: Date | null;
  lastPreview: string;
  unread: number;
  status: "OPEN" | "CLOSED";
}

/** Meta's standard messaging window. */
export const MESSAGING_WINDOW_MS = 24 * 3600_000;
/** Private replies to a comment: once, within 7 days. */
export const PRIVATE_REPLY_WINDOW_MS = 7 * 24 * 3600_000;
export const DEFAULT_OPT_OUT_WORDS = ["stop", "unsubscribe", "band karo"];

/** Lower-case, NFKC, collapsed spaces: safe for Hindi, Hinglish and emoji. */
export function normalizeText(text: string): string {
  return text.normalize("NFKC").toLocaleLowerCase("en-IN").replace(/\s+/g, " ").trim();
}

export function isOptOut(text: string, extraWords: string[] = []): boolean {
  const t = normalizeText(text).replace(/[.!?।]+$/u, "");
  return [...DEFAULT_OPT_OUT_WORDS, ...extraWords.map(normalizeText)].some((w) => w && t === w);
}
