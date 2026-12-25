import { mongo } from "mongoose";
import { mustObjectId, toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import { clampLimit, decodeCursor, toPage, type Page, type PageRequest } from "@/shared/pagination";
import type { Platform } from "@/modules/connections/domain/features";
import type { Contact, Conversation, Message } from "../domain/inbox";
import { ContactModel, ConversationModel, MessageModel, type ContactDoc, type ConversationDoc, type MessageDoc } from "./inbox.model";
import type { InboxDeletionRepository, InboxRepository, NewMessage } from "./inbox.repository";

const toContact = (d: ContactDoc): Contact => ({
  id: d._id.toHexString(),
  workspaceId: d.workspaceId.toHexString(),
  accountId: d.accountId.toHexString(),
  platform: d.platform,
  scopedUserId: d.scopedUserId,
  name: d.name ?? null,
  firstSeenAt: d.firstSeenAt,
  lastInboundAt: d.lastInboundAt ?? null,
  lastOutboundAt: d.lastOutboundAt ?? null,
  optedOut: !!d.optedOut,
  optedOutAt: d.optedOutAt ?? null,
  automationPausedUntil: d.automationPausedUntil ?? null,
  disclosedAt: d.disclosedAt ?? null,
  tags: d.tags ?? [],
});

const toConversation = (d: ConversationDoc): Conversation => ({
  id: d._id.toHexString(),
  workspaceId: d.workspaceId.toHexString(),
  accountId: d.accountId.toHexString(),
  contactId: d.contactId.toHexString(),
  platform: d.platform,
  lastMessageAt: d.lastMessageAt,
  lastInboundAt: d.lastInboundAt ?? null,
  lastPreview: d.lastPreview ?? "",
  unread: d.unread ?? 0,
  status: d.status,
});

const toMessage = (d: MessageDoc): Message => ({
  id: d._id.toHexString(),
  workspaceId: d.workspaceId.toHexString(),
  accountId: d.accountId.toHexString(),
  conversationId: d.conversationId.toHexString(),
  contactId: d.contactId.toHexString(),
  externalId: d.externalId ?? null,
  direction: d.direction,
  kind: d.kind,
  body: d.body,
  status: d.status,
  sentBy: d.sentBy,
  error: d.error ?? null,
  postId: d.postId ?? null,
  parentId: d.parentId ?? null,
  privateReplySentAt: d.privateReplySentAt ?? null,
  publicReplySentAt: d.publicReplySentAt ?? null,
  createdAt: d.createdAt,
});

function scope(workspaceId: string, id: string) {
  const ws = toObjectId(workspaceId);
  const oid = toObjectId(id);
  return ws && oid ? { _id: oid, workspaceId: ws } : null;
}

function cursorQuery(raw: string | null | undefined, field: string): Record<string, unknown> | null {
  const c = decodeCursor(raw);
  if (!c || typeof c.v !== "string") return null;
  const at = new Date(c.v);
  return { $or: [{ [field]: { $lt: at } }, { [field]: at, _id: { $lt: toObjectId(c.id) } }] };
}

export class MongoInboxRepository implements InboxRepository {
  async upsertContact(workspaceId: string, input: { accountId: string; platform: Platform; scopedUserId: string; name: string | null; at: Date }) {
    const filter = { workspaceId: mustObjectId(workspaceId), accountId: mustObjectId(input.accountId), scopedUserId: input.scopedUserId };
    const res = await ContactModel.findOneAndUpdate(
      filter,
      { $setOnInsert: { platform: input.platform, firstSeenAt: input.at, ...(input.name ? {} : { name: null }) }, ...(input.name ? { $set: { name: input.name } } : {}) },
      { upsert: true, returnDocument: "after", includeResultMetadata: true },
    );
    const doc = res.value!.toObject() as ContactDoc;
    return { contact: toContact(doc), created: !res.lastErrorObject?.updatedExisting };
  }

  async findContact(workspaceId: string, contactId: string) {
    const filter = scope(workspaceId, contactId);
    if (!filter) return null;
    const d = await ContactModel.findOne(filter).lean<ContactDoc>();
    return d ? toContact(d) : null;
  }

  async updateContact(workspaceId: string, contactId: string, patch: Partial<Contact>) {
    const filter = scope(workspaceId, contactId);
    if (!filter) return null;
    const d = await ContactModel.findOneAndUpdate(filter, { $set: patch }, { returnDocument: "after" }).lean<ContactDoc>();
    return d ? toContact(d) : null;
  }

  async upsertConversation(workspaceId: string, input: { accountId: string; contactId: string; platform: Platform; at: Date; preview: string; inbound: boolean }) {
    const d = await ConversationModel.findOneAndUpdate(
      { workspaceId: mustObjectId(workspaceId), contactId: mustObjectId(input.contactId) },
      {
        $setOnInsert: { accountId: mustObjectId(input.accountId), platform: input.platform },
        $max: { lastMessageAt: input.at, ...(input.inbound ? { lastInboundAt: input.at } : {}) },
        $set: { lastPreview: input.preview.slice(0, 140), ...(input.inbound ? { status: "OPEN" } : {}) },
        $inc: { unread: input.inbound ? 1 : 0 },
      },
      { upsert: true, returnDocument: "after" },
    ).lean<ConversationDoc>();
    return toConversation(d!);
  }

  async findConversation(workspaceId: string, conversationId: string) {
    const filter = scope(workspaceId, conversationId);
    if (!filter) return null;
    const d = await ConversationModel.findOne(filter).lean<ConversationDoc>();
    return d ? toConversation(d) : null;
  }

  async listConversations(workspaceId: string, filter: { accountId?: string; status?: "OPEN" | "CLOSED" }, page: PageRequest): Promise<Page<Conversation>> {
    const ws = toObjectId(workspaceId);
    if (!ws) return { items: [], nextCursor: null };
    const limit = clampLimit(page.limit);
    const q: Record<string, unknown> = { workspaceId: ws };
    if (filter.accountId) q.accountId = toObjectId(filter.accountId);
    if (filter.status) q.status = filter.status;
    const c = cursorQuery(page.cursor, "lastMessageAt");
    const rows = await ConversationModel.find(c ? { $and: [q, c] } : q).sort({ lastMessageAt: -1, _id: -1 }).limit(limit + 1).lean<ConversationDoc[]>();
    return toPage(rows.map(toConversation), limit, (x) => ({ v: x.lastMessageAt.toISOString(), id: x.id }));
  }

  async markRead(workspaceId: string, conversationId: string) {
    const filter = scope(workspaceId, conversationId);
    if (filter) await ConversationModel.updateOne(filter, { $set: { unread: 0 } });
  }

  async setConversationStatus(workspaceId: string, conversationId: string, status: "OPEN" | "CLOSED") {
    const filter = scope(workspaceId, conversationId);
    if (filter) await ConversationModel.updateOne(filter, { $set: { status } });
  }

  async insertMessage(workspaceId: string, input: NewMessage): Promise<Message | null> {
    try {
      const doc = await MessageModel.create({
        ...input,
        workspaceId: mustObjectId(workspaceId),
        accountId: mustObjectId(input.accountId),
        conversationId: mustObjectId(input.conversationId),
        contactId: mustObjectId(input.contactId),
      });
      return toMessage(doc.toObject());
    } catch (err) {
      if (err instanceof mongo.MongoServerError && err.code === 11000) return null;
      throw err;
    }
  }

  async findMessage(workspaceId: string, messageId: string) {
    const filter = scope(workspaceId, messageId);
    if (!filter) return null;
    const d = await MessageModel.findOne(filter).lean<MessageDoc>();
    return d ? toMessage(d) : null;
  }

  async findMessageByExternalId(workspaceId: string, accountId: string, externalId: string) {
    const ws = toObjectId(workspaceId);
    const acc = toObjectId(accountId);
    if (!ws || !acc) return null;
    const d = await MessageModel.findOne({ workspaceId: ws, accountId: acc, externalId: String(externalId) }).lean<MessageDoc>();
    return d ? toMessage(d) : null;
  }

  async listMessages(workspaceId: string, conversationId: string, page: PageRequest): Promise<Page<Message>> {
    const ws = toObjectId(workspaceId);
    const conv = toObjectId(conversationId);
    if (!ws || !conv) return { items: [], nextCursor: null };
    const limit = clampLimit(page.limit);
    const q = { workspaceId: ws, conversationId: conv };
    const c = cursorQuery(page.cursor, "createdAt");
    const rows = await MessageModel.find(c ? { $and: [q, c] } : q).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).lean<MessageDoc[]>();
    return toPage(rows.map(toMessage), limit, (x) => ({ v: x.createdAt.toISOString(), id: x.id }));
  }

  async listComments(workspaceId: string, filter: { accountId?: string }, page: PageRequest): Promise<Page<Message>> {
    const ws = toObjectId(workspaceId);
    if (!ws) return { items: [], nextCursor: null };
    const limit = clampLimit(page.limit);
    const q: Record<string, unknown> = { workspaceId: ws, kind: "COMMENT" };
    if (filter.accountId) q.accountId = toObjectId(filter.accountId);
    const c = cursorQuery(page.cursor, "createdAt");
    const rows = await MessageModel.find(c ? { $and: [q, c] } : q).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).lean<MessageDoc[]>();
    return toPage(rows.map(toMessage), limit, (x) => ({ v: x.createdAt.toISOString(), id: x.id }));
  }

  async claimPrivateReply(workspaceId: string, messageId: string, at: Date): Promise<boolean> {
    const filter = scope(workspaceId, messageId);
    if (!filter) return false;
    const res = await MessageModel.updateOne({ ...filter, kind: "COMMENT", privateReplySentAt: null }, { $set: { privateReplySentAt: at } });
    return res.modifiedCount === 1;
  }

  async releasePrivateReply(workspaceId: string, messageId: string) {
    const filter = scope(workspaceId, messageId);
    if (filter) await MessageModel.updateOne(filter, { $set: { privateReplySentAt: null } });
  }

  async markPublicReply(workspaceId: string, messageId: string, at: Date) {
    const filter = scope(workspaceId, messageId);
    if (filter) await MessageModel.updateOne(filter, { $set: { publicReplySentAt: at } });
  }

  countOutboundSince(workspaceId: string, accountId: string, since: Date): Promise<number> {
    const ws = toObjectId(workspaceId);
    const acc = toObjectId(accountId);
    if (!ws || !acc) return Promise.resolve(0);
    return MessageModel.countDocuments({ workspaceId: ws, accountId: acc, direction: "OUT", status: "SENT", createdAt: { $gte: since } });
  }

  async hasInboundSince(workspaceId: string, contactId: string, since: Date): Promise<boolean> {
    const ws = toObjectId(workspaceId);
    const c = toObjectId(contactId);
    if (!ws || !c) return false;
    return (await MessageModel.exists({ workspaceId: ws, contactId: c, direction: "IN", kind: { $ne: "COMMENT" }, createdAt: { $gt: since } })) !== null;
  }

  async deleteForWorkspace(workspaceId: string, opts?: TxOptions) {
    const ws = toObjectId(workspaceId);
    if (!ws) return;
    await MessageModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
    await ConversationModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
    await ContactModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
  }

  async exportForWorkspace(workspaceId: string, max: number) {
    const ws = toObjectId(workspaceId);
    if (!ws) return { contacts: [], messages: [] };
    const contacts = (await ContactModel.find({ workspaceId: ws }).limit(max).lean<ContactDoc[]>()).map(toContact);
    const messages = (await MessageModel.find({ workspaceId: ws }).sort({ createdAt: -1 }).limit(max).lean<MessageDoc[]>()).map(toMessage);
    return { contacts, messages };
  }
}

export class MongoInboxDeletionRepository implements InboxDeletionRepository {
  async deleteByScopedUserId(workspaceId: string, scopedUserId: string): Promise<number> {
    const ws = toObjectId(workspaceId);
    if (!ws || !scopedUserId) return 0;
    const contacts = await ContactModel.find({ workspaceId: ws, scopedUserId: String(scopedUserId) }, { _id: 1 }).lean<Array<{ _id: ContactDoc["_id"] }>>();
    const ids = contacts.map((c) => c._id);
    if (!ids.length) return 0;
    await MessageModel.deleteMany({ workspaceId: ws, contactId: { $in: ids } });
    await ConversationModel.deleteMany({ workspaceId: ws, contactId: { $in: ids } });
    await ContactModel.deleteMany({ workspaceId: ws, _id: { $in: ids } });
    return ids.length;
  }
}
