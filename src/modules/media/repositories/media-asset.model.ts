import mongoose, { Schema, type Model, type Types } from "mongoose";
import { MEDIA_STATUSES, type MediaStatus } from "../domain/media-asset";

export interface MediaAssetDoc {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  status: MediaStatus;
  kind: "image" | "video";
  key: string;
  mime: string;
  bytes: number;
  width: number;
  height: number;
  durationSec: number | null;
  fps: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  colorSpace: string | null;
  checksum: string | null;
  thumbKey: string | null;
  originalName: string;
  convertedFrom: string | null;
  parentId: Types.ObjectId | null;
  failureReason: string | null;
  source: "UPLOAD" | "CROP" | "AI";
  /** Upload key while pending (the processed file may get a different key). */
  uploadKey: string | null;
  declaredBytes: number | null;
  createdAt: Date;
  updatedAt: Date;
}

const mediaAssetSchema = new Schema<MediaAssetDoc>(
  {
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    status: { type: String, enum: MEDIA_STATUSES, required: true, default: "PENDING" },
    kind: { type: String, enum: ["image", "video"], required: true },
    key: { type: String, required: true },
    mime: { type: String, required: true },
    bytes: { type: Number, required: true, default: 0 },
    width: { type: Number, default: 0 },
    height: { type: Number, default: 0 },
    durationSec: { type: Number, default: null },
    fps: { type: Number, default: null },
    videoCodec: { type: String, default: null },
    audioCodec: { type: String, default: null },
    colorSpace: { type: String, default: null },
    checksum: { type: String, default: null },
    thumbKey: { type: String, default: null },
    originalName: { type: String, required: true, maxlength: 200 },
    convertedFrom: { type: String, default: null },
    parentId: { type: Schema.Types.ObjectId, default: null },
    failureReason: { type: String, default: null },
    source: { type: String, enum: ["UPLOAD", "CROP", "AI"], required: true, default: "UPLOAD" },
    uploadKey: { type: String, default: null },
    declaredBytes: { type: Number, default: null },
  },
  { collection: "mediaAssets", timestamps: true, versionKey: false },
);
mediaAssetSchema.index({ key: 1 }, { unique: true });
mediaAssetSchema.index({ workspaceId: 1, createdAt: -1, _id: -1 });
mediaAssetSchema.index({ workspaceId: 1, status: 1 });
mediaAssetSchema.index({ workspaceId: 1, checksum: 1 });

export const MediaAssetModel: Model<MediaAssetDoc> =
  (mongoose.models.MediaAsset as Model<MediaAssetDoc> | undefined) ?? mongoose.model<MediaAssetDoc>("MediaAsset", mediaAssetSchema);
