import mongoose, { Schema, type Model, type Types } from "mongoose";
import type { CapabilityMap } from "../domain/capability";
import { SOCIAL_ACCOUNT_STATUSES, type SocialAccountStatus } from "../domain/connection";
import { PLATFORMS, type Platform } from "../domain/features";

export interface SocialAccountDoc {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  connectionId: Types.ObjectId;
  platform: Platform;
  externalId: string;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  linkedPageId: string | null;
  pageTokenEnc: string | null;
  pageTasks: string[];
  capabilities: CapabilityMap;
  status: SocialAccountStatus;
  /** true while connected; one workspace at a time may claim an external account. */
  claimed: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const socialAccountSchema = new Schema<SocialAccountDoc>(
  {
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    connectionId: { type: Schema.Types.ObjectId, required: true },
    platform: { type: String, enum: PLATFORMS, required: true },
    externalId: { type: String, required: true },
    name: { type: String, required: true },
    username: { type: String, default: null },
    avatarUrl: { type: String, default: null },
    linkedPageId: { type: String, default: null },
    pageTokenEnc: { type: String, default: null },
    pageTasks: { type: [String], default: [] },
    capabilities: { type: Schema.Types.Mixed, default: () => ({}) },
    status: { type: String, enum: SOCIAL_ACCOUNT_STATUSES, required: true, default: "ACTIVE" },
    claimed: { type: Boolean, required: true, default: true },
  },
  { collection: "socialAccounts", timestamps: true, versionKey: false, minimize: false },
);
socialAccountSchema.index({ workspaceId: 1, platform: 1, externalId: 1 }, { unique: true });
socialAccountSchema.index({ platform: 1, externalId: 1 }, { unique: true, partialFilterExpression: { claimed: true } });
socialAccountSchema.index({ workspaceId: 1, connectionId: 1 });

export const SocialAccountModel: Model<SocialAccountDoc> =
  (mongoose.models.SocialAccount as Model<SocialAccountDoc> | undefined) ??
  mongoose.model<SocialAccountDoc>("SocialAccount", socialAccountSchema);
