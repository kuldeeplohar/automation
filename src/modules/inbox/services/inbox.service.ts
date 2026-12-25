import type { AuditService } from "@/modules/audit/services/audit.service";
import type { Actor } from "@/modules/auth/domain/actor";
import type { Clock } from "@/shared/clock";
import { NotFoundError, ValidationError } from "@/shared/errors";
import type { Page, PageRequest } from "@/shared/pagination";
import { z } from "zod";
import { parseInput } from "@/shared/validation/zod";
import { MESSAGING_WINDOW_MS, type Contact, type Conversation, type Message } from "../domain/inbox";
import type { InboxRepository } from "../repositories/inbox.repository";
import type { MessagingPolicyService } from "./messaging-policy.service";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id.");
const sendSchema = z.strictObject({ conversationId: objectId, text: z.string().trim().min(1, "Write a message.").max(4000), useHumanAgentTag: z.boolean().default(false) });
const commentReplySchema = z.strictObject({ messageId: objectId, kind: z.enum(["PUBLIC_REPLY", "PRIVATE_REPLY"]), text: z.string().trim().min(1, "Write a reply.").max(4000) });
const tagsSchema = z.strictObject({ contactId: objectId, tags: z.array(z.string().trim().min(1).max(40)).max(30) });

export interface ConversationSummary extends Conversation {
  contact: Contact | null;
  /** Time left in the 24-hour window, 0 when closed. */
  windowMsLeft: number;
}

/** Inbox for people: always scoped to the actor's workspace. */
export class InboxService {
  constructor(private readonly d: { inbox: InboxRepository; policy: MessagingPolicyService; audit: AuditService; clock: Clock }) {}

  private windowLeft(contact: Contact | null): number {
    if (!contact?.lastInboundAt) return 0;
    return Math.max(0, contact.lastInboundAt.getTime() + MESSAGING_WINDOW_MS - this.d.clock.now().getTime());
  }

  async conversations(actor: Actor, filter: { accountId?: string; status?: "OPEN" | "CLOSED" }, page: PageRequest): Promise<Page<ConversationSummary>> {
    const res = await this.d.inbox.listConversations(actor.workspaceId, filter, page);
    const items = await Promise.all(
      res.items.map(async (c) => {
        const contact = await this.d.inbox.findContact(actor.workspaceId, c.contactId);
        return { ...c, contact, windowMsLeft: this.windowLeft(contact) };
      }),
    );
    return { items, nextCursor: res.nextCursor };
  }

  async thread(actor: Actor, conversationId: string, page: PageRequest): Promise<{ conversation: ConversationSummary; messages: Page<Message> }> {
    const id = parseInput(objectId, conversationId);
    const conversation = await this.d.inbox.findConversation(actor.workspaceId, id);
    if (!conversation) throw new NotFoundError("Conversation not found.");
    const contact = await this.d.inbox.findContact(actor.workspaceId, conversation.contactId);
    await this.d.inbox.markRead(actor.workspaceId, id);
    return { conversation: { ...conversation, unread: 0, contact, windowMsLeft: this.windowLeft(contact) }, messages: await this.d.inbox.listMessages(actor.workspaceId, id, page) };
  }

  /** A person replies. Same policy as automation; automation then pauses for this contact. */
  async send(actor: Actor, input: unknown): Promise<void> {
    const data = parseInput(sendSchema, input);
    const conversation = await this.d.inbox.findConversation(actor.workspaceId, data.conversationId);
    if (!conversation) throw new NotFoundError("Conversation not found.");
    const res = await this.d.policy.send({ workspaceId: actor.workspaceId, accountId: conversation.accountId, contactId: conversation.contactId, kind: "TEXT", text: data.text, sentBy: "HUMAN", useHumanAgentTag: data.useHumanAgentTag });
    if (res.status !== "SENT") throw new ValidationError(res.reason, { text: [res.reason] });
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "inbox.reply_sent", target: { type: "conversation", id: conversation.id }, ip: actor.ip });
  }

  async replyToComment(actor: Actor, input: unknown): Promise<void> {
    const data = parseInput(commentReplySchema, input);
    const comment = await this.d.inbox.findMessage(actor.workspaceId, data.messageId);
    if (!comment || comment.kind !== "COMMENT") throw new NotFoundError("Comment not found.");
    const res = await this.d.policy.send({ workspaceId: actor.workspaceId, accountId: comment.accountId, contactId: comment.contactId, kind: data.kind, text: data.text, commentMessageId: comment.id, sentBy: "HUMAN" });
    if (res.status !== "SENT") throw new ValidationError(res.reason, { text: [res.reason] });
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "inbox.comment_replied", target: { type: "message", id: comment.id }, ip: actor.ip, metadata: { kind: data.kind } });
  }

  /** Human takeover: pause automation for this contact (hours), or hand back (0). */
  async setTakeover(actor: Actor, contactId: string, hours: number): Promise<Contact> {
    const id = parseInput(objectId, contactId);
    const h = Math.max(0, Math.min(168, Math.trunc(Number(hours) || 0)));
    const until = h > 0 ? new Date(this.d.clock.now().getTime() + h * 3600_000) : null;
    const c = await this.d.inbox.updateContact(actor.workspaceId, id, { automationPausedUntil: until });
    if (!c) throw new NotFoundError("Contact not found.");
    return c;
  }

  async setTags(actor: Actor, input: unknown): Promise<Contact> {
    const data = parseInput(tagsSchema, input);
    const c = await this.d.inbox.updateContact(actor.workspaceId, data.contactId, { tags: [...new Set(data.tags)] });
    if (!c) throw new NotFoundError("Contact not found.");
    return c;
  }

  async setStatus(actor: Actor, conversationId: string, status: "OPEN" | "CLOSED"): Promise<void> {
    const id = parseInput(objectId, conversationId);
    if (!(await this.d.inbox.findConversation(actor.workspaceId, id))) throw new NotFoundError("Conversation not found.");
    await this.d.inbox.setConversationStatus(actor.workspaceId, id, status === "CLOSED" ? "CLOSED" : "OPEN");
  }

  async comments(actor: Actor, filter: { accountId?: string }, page: PageRequest): Promise<Page<Message & { contactName: string | null }>> {
    const res = await this.d.inbox.listComments(actor.workspaceId, filter, page);
    const items = await Promise.all(res.items.map(async (m) => ({ ...m, contactName: (await this.d.inbox.findContact(actor.workspaceId, m.contactId))?.name ?? null })));
    return { items, nextCursor: res.nextCursor };
  }
}
