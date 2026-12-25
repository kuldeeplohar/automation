import mongoose, { Schema, type Model, type Types } from "mongoose";
import { PLATFORMS } from "@/modules/connections/domain/features";
import type { Contact, Conversation, Message } from "../domain/inbox";

type Oid = Types.ObjectId;
export type ContactDoc = Omit<Contact, "id" | "workspaceId" | "accountId"> & { _id: Oid; workspaceId: Oid; accountId: Oid };
export type ConversationDoc = Omit<Conversation, "id" | "workspaceId" | "accountId" | "contactId"> & { _id: Oid; workspaceId: Oid; accountId: Oid; contactId: Oid };
export type MessageDoc = Omit<Message, "id" | "workspaceId" | "accountId" | "conversationId" | "contactId"> & { _id: Oid; workspaceId: Oid; accountId: Oid; conversationId: Oid; contactId: Oid };

const contactSchema = new Schema<ContactDoc>(
  {
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    accountId: { type: Schema.Types.ObjectId, required: true },
    platform: { type: String, enum: PLATFORMS, required: true },
    scopedUserId: { type: String, required: true },
    name: { type: String, default: null },
    firstSeenAt: { type: Date, required: true },
    lastInboundAt: { type: Date, default: null },
    lastOutboundAt: { type: Date, default: null },
    optedOut: { type: Boolean, default: false },
    optedOutAt: { type: Date, default: null },
    automationPausedUntil: { type: Date, default: null },
    disclosedAt: { type: Date, default: null },
    tags: { type: [String], default: [] },
  },
  { collection: "contacts", versionKey: false },
);
contactSchema.index({ workspaceId: 1, accountId: 1, scopedUserId: 1 }, { unique: true });

const conversationSchema = new Schema<ConversationDoc>(
  {
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    accountId: { type: Schema.Types.ObjectId, required: true },
    contactId: { type: Schema.Types.ObjectId, required: true },
    platform: { type: String, enum: PLATFORMS, required: true },
    lastMessageAt: { type: Date, required: true },
    lastInboundAt: { type: Date, default: null },
    lastPreview: { type: String, default: "" },
    unread: { type: Number, default: 0 },
    status: { type: String, enum: ["OPEN", "CLOSED"], default: "OPEN" },
  },
  { collection: "conversations", versionKey: false },
);
conversationSchema.index({ workspaceId: 1, contactId: 1 }, { unique: true });
conversationSchema.index({ workspaceId: 1, lastMessageAt: -1, _id: -1 });

const messageSchema = new Schema<MessageDoc>(
  {
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    accountId: { type: Schema.Types.ObjectId, required: true },
    conversationId: { type: Schema.Types.ObjectId, required: true },
    contactId: { type: Schema.Types.ObjectId, required: true },
    externalId: { type: String, default: null },
    direction: { type: String, enum: ["IN", "OUT"], required: true },
    kind: { type: String, enum: ["TEXT", "IMAGE", "COMMENT", "PRIVATE_REPLY", "PUBLIC_REPLY"], required: true },
    body: { type: String, default: "", maxlength: 20_000 },
    status: { type: String, enum: ["RECEIVED", "SENT", "FAILED", "BLOCKED"], required: true },
    sentBy: { type: String, enum: ["CONTACT", "AUTOMATION", "HUMAN"], required: true },
    error: { type: String, default: null },
    postId: { type: String, default: null },
    parentId: { type: String, default: null },
    privateReplySentAt: { type: Date, default: null },
    publicReplySentAt: { type: Date, default: null },
  },
  { collection: "messages", versionKey: false, timestamps: { createdAt: true, updatedAt: false } },
);
// One stored copy of each Meta message/comment per account.
messageSchema.index({ accountId: 1, externalId: 1 }, { unique: true, partialFilterExpression: { externalId: { $type: "string" } } });
messageSchema.index({ workspaceId: 1, conversationId: 1, createdAt: -1, _id: -1 });
messageSchema.index({ workspaceId: 1, kind: 1, createdAt: -1 });
messageSchema.index({ accountId: 1, direction: 1, createdAt: -1 });

export const ContactModel: Model<ContactDoc> = (mongoose.models.Contact as Model<ContactDoc> | undefined) ?? mongoose.model<ContactDoc>("Contact", contactSchema);
export const ConversationModel: Model<ConversationDoc> =
  (mongoose.models.Conversation as Model<ConversationDoc> | undefined) ?? mongoose.model<ConversationDoc>("Conversation", conversationSchema);
export const MessageModel: Model<MessageDoc> = (mongoose.models.Message as Model<MessageDoc> | undefined) ?? mongoose.model<MessageDoc>("Message", messageSchema);
