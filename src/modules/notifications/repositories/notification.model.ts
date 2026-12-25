import mongoose, { Schema, type Model, type Types } from "mongoose";
import { NOTIFICATION_TYPES, type NotificationType } from "../domain/notification";

export interface NotificationDoc {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  readAt: Date | null;
  createdAt: Date;
}

const notificationSchema = new Schema<NotificationDoc>(
  {
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    title: { type: String, required: true, maxlength: 200 },
    body: { type: String, required: true, maxlength: 2000 },
    link: { type: String, default: null },
    readAt: { type: Date, default: null },
  },
  { collection: "notifications", timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
notificationSchema.index({ workspaceId: 1, createdAt: -1, _id: -1 });
notificationSchema.index({ workspaceId: 1, readAt: 1 });
// Notifications expire after 180 days.
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 });

export const NotificationModel: Model<NotificationDoc> =
  (mongoose.models.Notification as Model<NotificationDoc> | undefined) ?? mongoose.model<NotificationDoc>("Notification", notificationSchema);
