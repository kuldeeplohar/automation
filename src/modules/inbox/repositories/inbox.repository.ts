import type { TxOptions } from "@/shared/db/unit-of-work";
import type { Page, PageRequest } from "@/shared/pagination";
import type { Platform } from "@/modules/connections/domain/features";
import type { Contact, Conversation, Message, MessageKind, MessageSender, MessageStatus } from "../domain/inbox";

export interface NewMessage {
  accountId: string;
  conversationId: string;
  contactId: string;
  externalId: string | null;
  direction: "IN" | "OUT";
  kind: MessageKind;
  body: string;
  status: MessageStatus;
  sentBy: MessageSender;
  error?: string | null;
  postId?: string | null;
  parentId?: string | null;
  createdAt?: Date;
}

/** Tenant-scoped: every method takes the workspace id. Admins have no access to messages. */
export interface InboxRepository {
  upsertContact(workspaceId: string, input: { accountId: string; platform: Platform; scopedUserId: string; name: string | null; at: Date }): Promise<{ contact: Contact; created: boolean }>;
  findContact(workspaceId: string, contactId: string): Promise<Contact | null>;
  updateContact(workspaceId: string, contactId: string, patch: Partial<Pick<Contact, "lastInboundAt" | "lastOutboundAt" | "optedOut" | "optedOutAt" | "automationPausedUntil" | "disclosedAt" | "tags" | "name">>): Promise<Contact | null>;
  upsertConversation(workspaceId: string, input: { accountId: string; contactId: string; platform: Platform; at: Date; preview: string; inbound: boolean }): Promise<Conversation>;
  findConversation(workspaceId: string, conversationId: string): Promise<Conversation | null>;
  listConversations(workspaceId: string, filter: { accountId?: string; status?: "OPEN" | "CLOSED" }, page: PageRequest): Promise<Page<Conversation>>;
  markRead(workspaceId: string, conversationId: string): Promise<void>;
  setConversationStatus(workspaceId: string, conversationId: string, status: "OPEN" | "CLOSED"): Promise<void>;
  /** Inserts once per (account, externalId); returns null for a duplicate. */
  insertMessage(workspaceId: string, input: NewMessage): Promise<Message | null>;
  findMessage(workspaceId: string, messageId: string): Promise<Message | null>;
  findMessageByExternalId(workspaceId: string, accountId: string, externalId: string): Promise<Message | null>;
  listMessages(workspaceId: string, conversationId: string, page: PageRequest): Promise<Page<Message>>;
  listComments(workspaceId: string, filter: { accountId?: string }, page: PageRequest): Promise<Page<Message>>;
  /** Atomically claims the single private reply allowed per comment. */
  claimPrivateReply(workspaceId: string, messageId: string, at: Date): Promise<boolean>;
  releasePrivateReply(workspaceId: string, messageId: string): Promise<void>;
  markPublicReply(workspaceId: string, messageId: string, at: Date): Promise<void>;
  countOutboundSince(workspaceId: string, accountId: string, since: Date): Promise<number>;
  /** Inbound messages from the contact after a time (to allow a private-reply follow-up). */
  hasInboundSince(workspaceId: string, contactId: string, since: Date): Promise<boolean>;
  deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void>;
  exportForWorkspace(workspaceId: string, max: number): Promise<{ contacts: Contact[]; messages: Message[] }>;
}

/** Data-deletion requests from Meta: remove one person's data by their scoped id. */
export interface InboxDeletionRepository {
  deleteByScopedUserId(workspaceId: string, scopedUserId: string): Promise<number>;
}
