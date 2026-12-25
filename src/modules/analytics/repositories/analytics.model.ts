import mongoose, { Schema, type Model, type Types } from "mongoose";

export interface SnapshotDoc {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  accountId: Types.ObjectId;
  key: string;
  metrics: Record<string, number>;
  fetchedAt: Date;
}

const snapshotSchema = new Schema<SnapshotDoc>(
  {
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    accountId: { type: Schema.Types.ObjectId, required: true },
    key: { type: String, required: true },
    metrics: { type: Schema.Types.Mixed, default: () => ({}) },
    fetchedAt: { type: Date, required: true },
  },
  { collection: "analyticsSnapshots", versionKey: false, minimize: false },
);
snapshotSchema.index({ workspaceId: 1, accountId: 1, key: 1 }, { unique: true });
snapshotSchema.index({ fetchedAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600 });

export const AnalyticsSnapshotModel: Model<SnapshotDoc> =
  (mongoose.models.AnalyticsSnapshot as Model<SnapshotDoc> | undefined) ?? mongoose.model<SnapshotDoc>("AnalyticsSnapshot", snapshotSchema);
