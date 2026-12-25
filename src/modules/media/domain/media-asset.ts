import type { MediaMeta } from "./media-rules";

export const MEDIA_STATUSES = ["PENDING", "READY", "FAILED"] as const;
export type MediaStatus = (typeof MEDIA_STATUSES)[number];

export interface MediaAsset {
  id: string;
  workspaceId: string;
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
  parentId: string | null;
  failureReason: string | null;
  source: "UPLOAD" | "CROP" | "AI";
  createdAt: Date;
  updatedAt: Date;
}

export function toMediaMeta(a: MediaAsset): MediaMeta {
  return {
    id: a.id,
    kind: a.kind,
    mime: a.mime,
    bytes: a.bytes,
    width: a.width,
    height: a.height,
    durationSec: a.durationSec,
    fps: a.fps,
    videoCodec: a.videoCodec,
    audioCodec: a.audioCodec,
    colorSpace: a.colorSpace,
  };
}
