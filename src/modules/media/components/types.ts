import type { ActionResult } from "@/shared/result";

/** Serialisable media item for client components. */
export interface MediaItemView {
  id: string;
  kind: "image" | "video";
  mime: string;
  bytes: number;
  width: number;
  height: number;
  durationSec: number | null;
  fps: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  colorSpace: string | null;
  originalName: string;
  convertedFrom: string | null;
  previewUrl: string;
  thumbUrl: string | null;
  createdAt: string;
}

export interface MediaActions {
  requestUpload: (input: { fileName: string; contentType: string; bytes: number }) => Promise<ActionResult<{ assetId: string; upload: { url: string; method: "PUT"; headers: Record<string, string> } }>>;
  completeUpload: (assetId: string) => Promise<ActionResult<MediaItemView>>;
  list: (input: { cursor: string | null; kind: "image" | "video" | null }) => Promise<ActionResult<{ items: MediaItemView[]; nextCursor: string | null }>>;
  crop: (input: { assetId: string; left: number; top: number; width: number; height: number }) => Promise<ActionResult<MediaItemView>>;
  remove: (assetId: string) => Promise<ActionResult<undefined>>;
}
