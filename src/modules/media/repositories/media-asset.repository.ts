import type { TxOptions } from "@/shared/db/unit-of-work";
import type { Page, PageRequest } from "@/shared/pagination";
import type { MediaAsset } from "../domain/media-asset";

export interface NewPendingAsset {
  workspaceId: string;
  kind: "image" | "video";
  key: string;
  mime: string;
  originalName: string;
  declaredBytes: number;
  source: MediaAsset["source"];
  parentId?: string | null;
}

export type ReadyAssetPatch = Pick<MediaAsset, "key" | "mime" | "bytes" | "width" | "height" | "durationSec" | "fps" | "videoCodec" | "audioCodec" | "colorSpace" | "checksum" | "thumbKey" | "convertedFrom">;

export interface MediaAssetRepository {
  createPending(input: NewPendingAsset): Promise<MediaAsset & { uploadKey: string; declaredBytes: number }>;
  createReady(input: Omit<NewPendingAsset, "declaredBytes"> & ReadyAssetPatch): Promise<MediaAsset>;
  findById(workspaceId: string, assetId: string): Promise<MediaAsset | null>;
  findManyByIds(workspaceId: string, assetIds: string[]): Promise<MediaAsset[]>;
  findPending(workspaceId: string, assetId: string): Promise<{ asset: MediaAsset; uploadKey: string; declaredBytes: number } | null>;
  markReady(workspaceId: string, assetId: string, patch: ReadyAssetPatch): Promise<MediaAsset | null>;
  markFailed(workspaceId: string, assetId: string, reason: string): Promise<void>;
  list(workspaceId: string, filter: { kind?: "image" | "video" }, page: PageRequest): Promise<Page<MediaAsset>>;
  totalBytes(workspaceId: string): Promise<number>;
  delete(workspaceId: string, assetId: string): Promise<boolean>;
  listKeysForWorkspace(workspaceId: string): Promise<string[]>;
  deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void>;
}
