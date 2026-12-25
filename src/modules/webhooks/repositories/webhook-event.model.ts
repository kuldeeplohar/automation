import mongoose, { Schema, type Model, type Types } from "mongoose";
import type { InboundEvent } from "@/integrations/meta/webhook-parser";

export interface WebhookEventDoc {
  _id: Types.ObjectId;
  dedupeKey: string;
  connectionId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  accountId: Types.ObjectId;
  event: InboundEvent;
  status: "RECEIVED" | "PROCESSED" | "IGNORED" | "FAILED";
  note: string | null;
  receivedAt: Date;
  processedAt: Date | null;
}

const webhookEventSchema = new Schema<WebhookEventDoc>(
  {
    dedupeKey: { type: String, required: true },
    connectionId: { type: Schema.Types.ObjectId, required: true },
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    accountId: { type: Schema.Types.ObjectId, required: true },
    event: { type: Schema.Types.Mixed, required: true },
    status: { type: String, enum: ["RECEIVED", "PROCESSED", "IGNORED", "FAILED"], default: "RECEIVED" },
    note: { type: String, default: null },
    receivedAt: { type: Date, required: true },
    processedAt: { type: Date, default: null },
  },
  { collection: "webhookEvents", versionKey: false, minimize: false },
);
webhookEventSchema.index({ dedupeKey: 1 }, { unique: true });
// Meta retries for up to 36 hours; events are kept 30 days.
webhookEventSchema.index({ receivedAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600 });
webhookEventSchema.index({ workspaceId: 1, receivedAt: -1 });
webhookEventSchema.index({ status: 1, receivedAt: -1 });

export const WebhookEventModel: Model<WebhookEventDoc> =
  (mongoose.models.WebhookEvent as Model<WebhookEventDoc> | undefined) ?? mongoose.model<WebhookEventDoc>("WebhookEvent", webhookEventSchema);
