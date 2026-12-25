import mongoose, { Schema, type Model, type Types } from "mongoose";
import type { AiGeneration } from "../domain/generation";

export interface AiGenerationDoc {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  type: AiGeneration["type"];
  status: AiGeneration["status"];
  model: string;
  input: Record<string, unknown>;
  output: AiGeneration["output"];
  tokens: { input: number; output: number };
  error: string | null;
  createdBy: Types.ObjectId | null;
  createdAt: Date;
}

const aiGenerationSchema = new Schema<AiGenerationDoc>(
  {
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, enum: ["TEXT", "PART", "IMAGE", "AUTOPILOT"], required: true },
    status: { type: String, enum: ["SUCCEEDED", "FAILED", "BLOCKED"], required: true },
    model: { type: String, required: true },
    input: { type: Schema.Types.Mixed, default: () => ({}) },
    output: { type: Schema.Types.Mixed, default: null },
    tokens: { input: { type: Number, default: 0 }, output: { type: Number, default: 0 } },
    error: { type: String, default: null },
    createdBy: { type: Schema.Types.ObjectId, default: null },
  },
  { collection: "aiGenerations", timestamps: { createdAt: true, updatedAt: false }, versionKey: false, minimize: false },
);
aiGenerationSchema.index({ workspaceId: 1, createdAt: -1 });
aiGenerationSchema.index({ createdAt: -1 });

export const AiGenerationModel: Model<AiGenerationDoc> =
  (mongoose.models.AiGeneration as Model<AiGenerationDoc> | undefined) ?? mongoose.model<AiGenerationDoc>("AiGeneration", aiGenerationSchema);
