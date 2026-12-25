import { mustObjectId, toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import { clampLimit, decodeCursor, toPage, type Page, type PageRequest } from "@/shared/pagination";
import type { MediaAsset } from "../domain/media-asset";
import { MediaAssetModel, type MediaAssetDoc } from "./media-asset.model";
import type { MediaAssetRepository, NewPendingAsset, ReadyAssetPatch } from "./media-asset.repository";

function toAsset(d: MediaAssetDoc): MediaAsset {
  return {
    id: d._id.toHexString(),
    workspaceId: d.workspaceId.toHexString(),
    status: d.status,
    kind: d.kind,
    key: d.key,
    mime: d.mime,
    bytes: d.bytes,
    width: d.width,
    height: d.height,
    durationSec: d.durationSec ?? null,
    fps: d.fps ?? null,
    videoCodec: d.videoCodec ?? null,
    audioCodec: d.audioCodec ?? null,
    colorSpace: d.colorSpace ?? null,
    checksum: d.checksum ?? null,
    thumbKey: d.thumbKey ?? null,
    originalName: d.originalName,
    convertedFrom: d.convertedFrom ?? null,
    parentId: d.parentId ? d.parentId.toHexString() : null,
    failureReason: d.failureReason ?? null,
    source: d.source,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}

function scope(workspaceId: string, assetId: string) {
  const ws = toObjectId(workspaceId);
  const id = toObjectId(assetId);
  return ws && id ? { _id: id, workspaceId: ws } : null;
}

export class MongoMediaAssetRepository implements MediaAssetRepository {
  async createPending(input: NewPendingAsset) {
    const doc = await MediaAssetModel.create({
      workspaceId: mustObjectId(input.workspaceId),
      kind: input.kind,
      key: input.key,
      uploadKey: input.key,
      mime: input.mime,
      originalName: input.originalName,
      declaredBytes: input.declaredBytes,
      source: input.source,
      parentId: toObjectId(input.parentId ?? null),
      status: "PENDING",
    });
    return { ...toAsset(doc.toObject()), uploadKey: input.key, declaredBytes: input.declaredBytes };
  }

  async createReady(input: Omit<NewPendingAsset, "declaredBytes"> & ReadyAssetPatch): Promise<MediaAsset> {
    const doc = await MediaAssetModel.create({ ...input, workspaceId: mustObjectId(input.workspaceId), parentId: toObjectId(input.parentId ?? null), status: "READY" });
    return toAsset(doc.toObject());
  }

  async findById(workspaceId: string, assetId: string): Promise<MediaAsset | null> {
    const filter = scope(workspaceId, assetId);
    if (!filter) return null;
    const d = await MediaAssetModel.findOne(filter).lean<MediaAssetDoc>();
    return d ? toAsset(d) : null;
  }

  async findManyByIds(workspaceId: string, assetIds: string[]): Promise<MediaAsset[]> {
    const ws = toObjectId(workspaceId);
    const ids = assetIds.map(toObjectId).filter((x): x is NonNullable<typeof x> => !!x);
    if (!ws || !ids.length) return [];
    const docs = await MediaAssetModel.find({ workspaceId: ws, _id: { $in: ids } }).lean<MediaAssetDoc[]>();
    const byId = new Map(docs.map((d) => [d._id.toHexString(), toAsset(d)]));
    return assetIds.map((id) => byId.get(id)).filter((x): x is MediaAsset => !!x);
  }

  async findPending(workspaceId: string, assetId: string) {
    const filter = scope(workspaceId, assetId);
    if (!filter) return null;
    const d = await MediaAssetModel.findOne({ ...filter, status: "PENDING" }).lean<MediaAssetDoc>();
    return d && d.uploadKey ? { asset: toAsset(d), uploadKey: d.uploadKey, declaredBytes: d.declaredBytes ?? 0 } : null;
  }

  async markReady(workspaceId: string, assetId: string, patch: ReadyAssetPatch): Promise<MediaAsset | null> {
    const filter = scope(workspaceId, assetId);
    if (!filter) return null;
    const d = await MediaAssetModel.findOneAndUpdate({ ...filter, status: "PENDING" }, { $set: { ...patch, status: "READY", uploadKey: null } }, { returnDocument: "after" }).lean<MediaAssetDoc>();
    return d ? toAsset(d) : null;
  }

  async markFailed(workspaceId: string, assetId: string, reason: string): Promise<void> {
    const filter = scope(workspaceId, assetId);
    if (!filter) return;
    await MediaAssetModel.updateOne(filter, { $set: { status: "FAILED", failureReason: reason, uploadKey: null } });
  }

  async list(workspaceId: string, filter: { kind?: "image" | "video" }, page: PageRequest): Promise<Page<MediaAsset>> {
    const ws = toObjectId(workspaceId);
    if (!ws) return { items: [], nextCursor: null };
    const limit = clampLimit(page.limit);
    const query: Record<string, unknown> = { workspaceId: ws, status: "READY" };
    if (filter.kind) query.kind = filter.kind;
    const c = decodeCursor(page.cursor);
    if (c && typeof c.v === "string") {
      const at = new Date(c.v);
      query.$or = [{ createdAt: { $lt: at } }, { createdAt: at, _id: { $lt: toObjectId(c.id) } }];
    }
    const rows = await MediaAssetModel.find(query).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).lean<MediaAssetDoc[]>();
    return toPage(rows.map(toAsset), limit, (a) => ({ v: a.createdAt.toISOString(), id: a.id }));
  }

  async totalBytes(workspaceId: string): Promise<number> {
    const ws = toObjectId(workspaceId);
    if (!ws) return 0;
    const [row] = await MediaAssetModel.aggregate<{ total: number }>([
      { $match: { workspaceId: ws, status: { $in: ["READY", "PENDING"] } } },
      { $group: { _id: null, total: { $sum: { $max: ["$bytes", { $ifNull: ["$declaredBytes", 0] }] } } } },
    ]);
    return row?.total ?? 0;
  }

  async delete(workspaceId: string, assetId: string): Promise<boolean> {
    const filter = scope(workspaceId, assetId);
    if (!filter) return false;
    return (await MediaAssetModel.deleteOne(filter)).deletedCount === 1;
  }

  async listKeysForWorkspace(workspaceId: string): Promise<string[]> {
    const ws = toObjectId(workspaceId);
    if (!ws) return [];
    const docs = await MediaAssetModel.find({ workspaceId: ws }, { key: 1, thumbKey: 1, uploadKey: 1 }).lean<MediaAssetDoc[]>();
    return docs.flatMap((d) => [d.key, d.thumbKey, d.uploadKey].filter((k): k is string => !!k));
  }

  async deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void> {
    const ws = toObjectId(workspaceId);
    if (!ws) return;
    await MediaAssetModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
  }
}
