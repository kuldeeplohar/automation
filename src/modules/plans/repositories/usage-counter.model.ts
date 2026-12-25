import mongoose, { Schema, type Model, type Types } from "mongoose";
import { USAGE_METRICS, type UsageMetric } from "../domain/plan";

export interface UsageCounterDoc {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  metric: UsageMetric;
  period: string;
  used: number;
  updatedAt: Date;
}

const usageCounterSchema = new Schema<UsageCounterDoc>(
  {
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    metric: { type: String, enum: USAGE_METRICS, required: true },
    period: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    used: { type: Number, required: true, default: 0, min: 0 },
  },
  { collection: "usageCounters", timestamps: { createdAt: false, updatedAt: true }, versionKey: false },
);
usageCounterSchema.index({ workspaceId: 1, metric: 1, period: 1 }, { unique: true });

export const UsageCounterModel: Model<UsageCounterDoc> =
  (mongoose.models.UsageCounter as Model<UsageCounterDoc> | undefined) ??
  mongoose.model<UsageCounterDoc>("UsageCounter", usageCounterSchema);
