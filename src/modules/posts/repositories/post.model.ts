import mongoose, { Schema, type Model, type Types } from "mongoose";
import { POST_FORMATS, type PostFormat } from "@/modules/media/domain/media-rules";
import { PLATFORMS, type Platform } from "@/modules/connections/domain/features";
import { POST_SOURCES, POST_STATUSES, TARGET_STATUSES, type PostSource, type PostStatus, type TargetError, type TargetStatus } from "../domain/post";

export interface PostDoc {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  content: string;
  link: string | null;
  mediaIds: Types.ObjectId[];
  altText: string | null;
  scheduledAt: Date | null;
  timezone: string;
  status: PostStatus;
  source: PostSource;
  createdBy: Types.ObjectId;
  approvedBy: Types.ObjectId | null;
  approvedAt: Date | null;
  version: number;
  usagePeriod: string | null;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const postSchema = new Schema<PostDoc>(
  {
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    content: { type: String, default: "", maxlength: 70_000 },
    link: { type: String, default: null, maxlength: 2000 },
    mediaIds: { type: [Schema.Types.ObjectId], default: [] },
    altText: { type: String, default: null, maxlength: 2000 },
    scheduledAt: { type: Date, default: null },
    timezone: { type: String, required: true },
    status: { type: String, enum: POST_STATUSES, required: true, default: "DRAFT" },
    source: { type: String, enum: POST_SOURCES, required: true, default: "MANUAL" },
    createdBy: { type: Schema.Types.ObjectId, required: true },
    approvedBy: { type: Schema.Types.ObjectId, default: null },
    approvedAt: { type: Date, default: null },
    version: { type: Number, required: true, default: 0 },
    usagePeriod: { type: String, default: null },
    publishedAt: { type: Date, default: null },
  },
  { collection: "posts", timestamps: true, versionKey: false },
);
postSchema.index({ workspaceId: 1, scheduledAt: 1 });
postSchema.index({ workspaceId: 1, status: 1, updatedAt: -1, _id: -1 });
postSchema.index({ workspaceId: 1, mediaIds: 1, status: 1 });

export const PostModel: Model<PostDoc> = (mongoose.models.Post as Model<PostDoc> | undefined) ?? mongoose.model<PostDoc>("Post", postSchema);

export interface PostTargetDoc {
  _id: Types.ObjectId;
  postId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  socialAccountId: Types.ObjectId;
  platform: Platform;
  format: PostFormat;
  captionOverride: string | null;
  status: TargetStatus;
  scheduledAt: Date | null;
  containerId: string | null;
  childContainerIds: string[];
  externalPostId: string | null;
  permalink: string | null;
  attempts: number;
  lastError: TargetError | null;
  publishAttemptStartedAt: Date | null;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const postTargetSchema = new Schema<PostTargetDoc>(
  {
    postId: { type: Schema.Types.ObjectId, required: true },
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    socialAccountId: { type: Schema.Types.ObjectId, required: true },
    platform: { type: String, enum: PLATFORMS, required: true },
    format: { type: String, enum: POST_FORMATS, required: true },
    captionOverride: { type: String, default: null, maxlength: 70_000 },
    status: { type: String, enum: TARGET_STATUSES, required: true, default: "DRAFT" },
    scheduledAt: { type: Date, default: null },
    containerId: { type: String, default: null },
    childContainerIds: { type: [String], default: [] },
    externalPostId: { type: String, default: null },
    permalink: { type: String, default: null },
    attempts: { type: Number, required: true, default: 0 },
    lastError: { type: Schema.Types.Mixed, default: null },
    publishAttemptStartedAt: { type: Date, default: null },
    publishedAt: { type: Date, default: null },
  },
  { collection: "postTargets", timestamps: true, versionKey: false },
);
postTargetSchema.index({ status: 1, scheduledAt: 1 });
postTargetSchema.index({ workspaceId: 1, postId: 1 });
postTargetSchema.index({ workspaceId: 1, socialAccountId: 1, format: 1, publishedAt: -1 });

export const PostTargetModel: Model<PostTargetDoc> =
  (mongoose.models.PostTarget as Model<PostTargetDoc> | undefined) ?? mongoose.model<PostTargetDoc>("PostTarget", postTargetSchema);
