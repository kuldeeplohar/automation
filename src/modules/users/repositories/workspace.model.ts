import mongoose, { Schema, type Model, type Types } from "mongoose";
import { DEFAULT_TIMEZONE, type BrandProfile } from "../domain/workspace";

export interface WorkspaceDoc {
  _id: Types.ObjectId;
  ownerId: Types.ObjectId;
  name: string;
  planId: Types.ObjectId;
  timezone: string;
  brandProfile: BrandProfile;
  createdAt: Date;
  updatedAt: Date;
}

const brandProfileSchema = new Schema<BrandProfile>(
  {
    businessName: String,
    industry: String,
    products: String,
    audience: String,
    tone: String,
    language: { type: String, enum: ["hindi", "hinglish", "english"] },
    colours: [String],
    logoMediaId: { type: String, default: null },
    bannedWords: [String],
    requiredDisclaimers: [String],
  },
  { _id: false },
);

const workspaceSchema = new Schema<WorkspaceDoc>(
  {
    ownerId: { type: Schema.Types.ObjectId, required: true, ref: "User" },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    planId: { type: Schema.Types.ObjectId, required: true, ref: "Plan" },
    timezone: { type: String, required: true, default: DEFAULT_TIMEZONE },
    brandProfile: { type: brandProfileSchema, default: () => ({}) },
  },
  { collection: "workspaces", timestamps: true, versionKey: false },
);
workspaceSchema.index({ ownerId: 1, createdAt: 1 });
workspaceSchema.index({ planId: 1 });

export const WorkspaceModel: Model<WorkspaceDoc> =
  (mongoose.models.Workspace as Model<WorkspaceDoc> | undefined) ??
  mongoose.model<WorkspaceDoc>("Workspace", workspaceSchema);
