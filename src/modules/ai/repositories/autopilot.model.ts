import mongoose, { Schema, type Model, type Types } from "mongoose";
import type { AutopilotConfig } from "../domain/autopilot";

export type AutopilotDoc = Omit<AutopilotConfig, "workspaceId" | "targets"> & {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  targets: Array<{ socialAccountId: Types.ObjectId; format: string }>;
  /** Lease so only one worker runs a workspace's slot. */
  lockedUntil: Date | null;
};

const autopilotSchema = new Schema<AutopilotDoc>(
  {
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    enabled: { type: Boolean, default: false },
    paused: { type: Boolean, default: false },
    topics: { type: [String], default: [] },
    days: { type: [Number], default: [] },
    times: { type: [String], default: [] },
    targets: { type: [{ socialAccountId: Schema.Types.ObjectId, format: String, _id: false }], default: [] },
    mode: { type: String, enum: ["REQUIRE_APPROVAL", "AUTO_PUBLISH"], default: "REQUIRE_APPROVAL" },
    dailyCap: { type: Number, default: 1 },
    language: { type: String, default: null },
    topicCursor: { type: Number, default: 0 },
    nextSlotAt: { type: Date, default: null },
    lastRunAt: { type: Date, default: null },
    lastError: { type: String, default: null },
    lockedUntil: { type: Date, default: null },
  },
  { collection: "autopilotConfigs", timestamps: true, versionKey: false },
);
autopilotSchema.index({ workspaceId: 1 }, { unique: true });
autopilotSchema.index({ enabled: 1, paused: 1, nextSlotAt: 1 });

export const AutopilotModel: Model<AutopilotDoc> =
  (mongoose.models.Autopilot as Model<AutopilotDoc> | undefined) ?? mongoose.model<AutopilotDoc>("Autopilot", autopilotSchema);
