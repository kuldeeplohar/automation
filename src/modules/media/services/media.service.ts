import { randomUUID } from "node:crypto";
import { MediaRejectedError, type MediaProcessor } from "@/integrations/media/processor";
import type { ObjectStorage, UploadTarget } from "@/integrations/storage/storage";
import type { AuditService } from "@/modules/audit/services/audit.service";
import type { Actor } from "@/modules/auth/domain/actor";
import type { PlanRepository } from "@/modules/plans/repositories/plan.repository";
import type { WorkspaceRepository } from "@/modules/users/repositories/workspace.repository";
import { randomToken } from "@/shared/crypto/tokens";
import { ConflictError, NotFoundError, QuotaExceededError, ValidationError } from "@/shared/errors";
import { logger } from "@/shared/logger";
import type { Page, PageRequest } from "@/shared/pagination";
import { RATE_LIMITS, type RateLimiter } from "@/shared/rate-limit/rate-limiter";
import { parseInput } from "@/shared/validation/zod";
import type { MediaAsset } from "../domain/media-asset";
import { MEDIA_RULES } from "../domain/media-rules";
import type { MediaAssetRepository } from "../repositories/media-asset.repository";
import { assetIdSchema, cropSchema, requestUploadSchema } from "../schemas/media.schemas";

export interface MediaServiceDeps {
  assets: MediaAssetRepository;
  storage: ObjectStorage;
  processor: MediaProcessor;
  plans: PlanRepository;
  workspaces: WorkspaceRepository;
  rateLimiter: RateLimiter;
  audit: AuditService;
  /** Set by the posts module: an asset used by an unpublished post cannot be deleted. */
  isAssetInUse?: (workspaceId: string, assetId: string) => Promise<boolean>;
}

/** URLs given to Meta must stay valid through publishing (retries included). */
export const PUBLISH_URL_TTL_SEC = 7 * 24 * 3600;
const PREVIEW_URL_TTL_SEC = 3600;
const UPLOAD_URL_TTL_SEC = 15 * 60;

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/quicktime": "mov" };

export interface MediaView extends MediaAsset {
  previewUrl: string;
  thumbUrl: string | null;
}

export class MediaService {
  constructor(private readonly d: MediaServiceDeps) {}

  /** Unguessable key: workspace folder + 192 random bits. */
  private newKey(workspaceId: string, mime: string): string {
    return `m/${workspaceId}/${randomToken(24)}/${randomUUID()}.${EXT[mime] ?? "bin"}`;
  }

  private async assertStorageQuota(actor: Actor, extraBytes: number): Promise<void> {
    const workspace = await this.d.workspaces.findForOwner(actor.workspaceId, actor.userId);
    if (!workspace) throw new NotFoundError();
    const plan = await this.d.plans.findById(workspace.planId);
    const limit = plan?.limits.storageBytes ?? null;
    if (limit === null) return;
    const used = await this.d.assets.totalBytes(actor.workspaceId);
    if (used + extraBytes > limit) {
      throw new QuotaExceededError(`This upload would go over your ${Math.round(limit / (1024 * 1024))} MB storage limit. Delete unused media or upgrade your plan.`);
    }
  }

  /** Step 1: the browser asks for an upload URL for one file of an exact size and type. */
  async requestUpload(actor: Actor, input: unknown): Promise<{ assetId: string; upload: UploadTarget }> {
    const data = parseInput(requestUploadSchema, input);
    await this.d.rateLimiter.consume([{ rule: RATE_LIMITS.uploadUser, subject: actor.userId }]);
    await this.assertStorageQuota(actor, data.bytes);
    const key = this.newKey(actor.workspaceId, data.contentType);
    const asset = await this.d.assets.createPending({
      workspaceId: actor.workspaceId,
      kind: data.contentType.startsWith("image/") ? "image" : "video",
      key,
      mime: data.contentType,
      originalName: data.fileName.replace(/[^\p{L}\p{N} ._-]/gu, "_").slice(0, 200),
      declaredBytes: data.bytes,
      source: "UPLOAD",
    });
    const upload = await this.d.storage.createUploadUrl(key, data.contentType, data.bytes, UPLOAD_URL_TTL_SEC);
    return { assetId: asset.id, upload };
  }

  /**
   * Step 2: after the browser uploaded, the server checks the real file type,
   * rejects corrupt or unsupported files, strips metadata and converts images
   * to sRGB JPEG. Nothing is cropped silently.
   */
  async completeUpload(actor: Actor, rawAssetId: unknown): Promise<MediaView> {
    const assetId = parseInput(assetIdSchema, rawAssetId);
    const pending = await this.d.assets.findPending(actor.workspaceId, assetId);
    if (!pending) throw new NotFoundError("This upload was not found or is already processed.");
    const info = await this.d.storage.head(pending.uploadKey);
    if (!info) throw new ValidationError("The file has not finished uploading. Try again.");
    if (info.bytes !== pending.declaredBytes) {
      await this.fail(actor.workspaceId, assetId, pending.uploadKey, "The uploaded file size does not match.");
      throw new ValidationError("The uploaded file size does not match. Upload it again.");
    }

    try {
      const max = pending.asset.kind === "image" ? MEDIA_RULES.upload.maxImageUploadBytes : MEDIA_RULES.upload.maxVideoUploadBytes;
      const buffer = await this.d.storage.read(pending.uploadKey, max);
      const detected = await this.d.processor.detect(buffer);
      if (detected.kind !== pending.asset.kind) throw new MediaRejectedError("The file contents do not match its type.");

      let ready: MediaAsset | null;
      if (detected.kind === "image") {
        const img = await this.d.processor.processImage(buffer, detected.mime);
        const key = this.newKey(actor.workspaceId, "image/jpeg");
        const thumbKey = this.newKey(actor.workspaceId, "image/jpeg");
        await this.d.storage.write(key, img.body, "image/jpeg");
        await this.d.storage.write(thumbKey, img.thumbnail, "image/jpeg");
        await this.d.storage.delete(pending.uploadKey);
        ready = await this.d.assets.markReady(actor.workspaceId, assetId, {
          key,
          mime: img.mime,
          bytes: img.bytes,
          width: img.width,
          height: img.height,
          durationSec: null,
          fps: null,
          videoCodec: null,
          audioCodec: null,
          colorSpace: img.colorSpace,
          checksum: img.checksum,
          thumbKey,
          convertedFrom: img.convertedFrom,
        });
      } else {
        const v = await this.d.processor.probeVideo(buffer, detected.mime);
        ready = await this.d.assets.markReady(actor.workspaceId, assetId, {
          key: pending.uploadKey,
          mime: v.mime,
          bytes: v.bytes,
          width: v.width,
          height: v.height,
          durationSec: v.durationSec,
          fps: v.fps,
          videoCodec: v.videoCodec,
          audioCodec: v.audioCodec,
          colorSpace: null,
          checksum: v.checksum,
          thumbKey: null,
          convertedFrom: null,
        });
      }
      if (!ready) throw new ConflictError("This upload was already processed.");
      await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "media.uploaded", target: { type: "mediaAsset", id: assetId }, ip: actor.ip, metadata: { kind: ready.kind, bytes: ready.bytes } });
      return this.view(ready);
    } catch (err) {
      if (err instanceof MediaRejectedError) {
        await this.fail(actor.workspaceId, assetId, pending.uploadKey, err.message);
        throw new ValidationError(err.message, { file: [err.message] });
      }
      throw err;
    }
  }

  /** Crops into a new asset; the original stays as it is. */
  async crop(actor: Actor, input: unknown): Promise<MediaView> {
    const data = parseInput(cropSchema, input);
    const source = await this.d.assets.findById(actor.workspaceId, data.assetId);
    if (!source || source.status !== "READY") throw new NotFoundError("Image not found.");
    if (source.kind !== "image") throw new ValidationError("Only images can be cropped here.");
    await this.assertStorageQuota(actor, source.bytes);
    const buffer = await this.d.storage.read(source.key, MEDIA_RULES.upload.maxImageUploadBytes);
    let img;
    try {
      img = await this.d.processor.crop(buffer, data);
    } catch (err) {
      if (err instanceof MediaRejectedError) throw new ValidationError(err.message);
      throw err;
    }
    const key = this.newKey(actor.workspaceId, "image/jpeg");
    const thumbKey = this.newKey(actor.workspaceId, "image/jpeg");
    await this.d.storage.write(key, img.body, "image/jpeg");
    await this.d.storage.write(thumbKey, img.thumbnail, "image/jpeg");
    const created = await this.d.assets.createReady({
      workspaceId: actor.workspaceId,
      kind: "image",
      key,
      mime: "image/jpeg",
      originalName: `${source.originalName.replace(/\.[^.]+$/, "")} (cropped).jpg`,
      source: "CROP",
      parentId: source.id,
      bytes: img.bytes,
      width: img.width,
      height: img.height,
      durationSec: null,
      fps: null,
      videoCodec: null,
      audioCodec: null,
      colorSpace: "srgb",
      checksum: img.checksum,
      thumbKey,
      convertedFrom: null,
    });
    return this.view(created);
  }

  /** Stores an already-processed image (e.g. generated by AI). */
  async storeGeneratedImage(actor: Actor, body: Buffer, name: string): Promise<MediaView> {
    await this.assertStorageQuota(actor, body.length);
    const detected = await this.d.processor.detect(body);
    if (detected.kind !== "image") throw new ValidationError("The generated file is not an image.");
    const img = await this.d.processor.processImage(body, detected.mime);
    const key = this.newKey(actor.workspaceId, "image/jpeg");
    const thumbKey = this.newKey(actor.workspaceId, "image/jpeg");
    await this.d.storage.write(key, img.body, "image/jpeg");
    await this.d.storage.write(thumbKey, img.thumbnail, "image/jpeg");
    const created = await this.d.assets.createReady({
      workspaceId: actor.workspaceId,
      kind: "image",
      key,
      mime: "image/jpeg",
      originalName: name.slice(0, 200),
      source: "AI",
      bytes: img.bytes,
      width: img.width,
      height: img.height,
      durationSec: null,
      fps: null,
      videoCodec: null,
      audioCodec: null,
      colorSpace: "srgb",
      checksum: img.checksum,
      thumbKey,
      convertedFrom: img.convertedFrom,
    });
    return this.view(created);
  }

  async list(actor: Actor, filter: { kind?: "image" | "video" }, page: PageRequest): Promise<Page<MediaView>> {
    const res = await this.d.assets.list(actor.workspaceId, filter, page);
    return { items: await Promise.all(res.items.map((a) => this.view(a))), nextCursor: res.nextCursor };
  }

  async get(actor: Actor, rawAssetId: unknown): Promise<MediaView> {
    const assetId = parseInput(assetIdSchema, rawAssetId);
    const asset = await this.d.assets.findById(actor.workspaceId, assetId);
    if (!asset || asset.status !== "READY") throw new NotFoundError("Media not found.");
    return this.view(asset);
  }

  async delete(actor: Actor, rawAssetId: unknown): Promise<void> {
    const assetId = parseInput(assetIdSchema, rawAssetId);
    const asset = await this.d.assets.findById(actor.workspaceId, assetId);
    if (!asset) throw new NotFoundError("Media not found.");
    if (await this.d.isAssetInUse?.(actor.workspaceId, assetId)) {
      throw new ConflictError("This file is used by a scheduled or draft post. Remove it from the post first.");
    }
    await this.d.assets.delete(actor.workspaceId, assetId);
    for (const key of [asset.key, asset.thumbKey]) {
      if (key) await this.d.storage.delete(key).catch((err: unknown) => logger.warn({ err }, "Could not delete media object"));
    }
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "media.deleted", target: { type: "mediaAsset", id: assetId }, ip: actor.ip });
  }

  async usage(actor: Actor): Promise<{ usedBytes: number; limitBytes: number | null }> {
    const workspace = await this.d.workspaces.findForOwner(actor.workspaceId, actor.userId);
    const plan = workspace ? await this.d.plans.findById(workspace.planId) : null;
    return { usedBytes: await this.d.assets.totalBytes(actor.workspaceId), limitBytes: plan?.limits.storageBytes ?? null };
  }

  /** For publishers (worker): a public HTTPS URL valid through publishing. */
  async publishUrl(workspaceId: string, assetId: string): Promise<{ asset: MediaAsset; url: string }> {
    const asset = await this.d.assets.findById(workspaceId, assetId);
    if (!asset || asset.status !== "READY") throw new NotFoundError("A media file of this post no longer exists.");
    return { asset, url: await this.d.storage.url(asset.key, PUBLISH_URL_TTL_SEC) };
  }

  /** Reads a ready image (e.g. the brand logo for overlays). */
  async readImage(workspaceId: string, assetId: string): Promise<Buffer | null> {
    const asset = await this.d.assets.findById(workspaceId, assetId);
    if (!asset || asset.status !== "READY" || asset.kind !== "image") return null;
    return this.d.storage.read(asset.key, MEDIA_RULES.upload.maxImageUploadBytes);
  }

  /** Workspace deletion: remove every stored object. */
  async purgeObjects(workspaceId: string): Promise<void> {
    for (const key of await this.d.assets.listKeysForWorkspace(workspaceId)) {
      await this.d.storage.delete(key).catch(() => undefined);
    }
  }

  private async view(asset: MediaAsset): Promise<MediaView> {
    return {
      ...asset,
      previewUrl: await this.d.storage.url(asset.key, PREVIEW_URL_TTL_SEC),
      thumbUrl: asset.thumbKey ? await this.d.storage.url(asset.thumbKey, PREVIEW_URL_TTL_SEC) : null,
    };
  }

  private async fail(workspaceId: string, assetId: string, key: string, reason: string): Promise<void> {
    await this.d.assets.markFailed(workspaceId, assetId, reason);
    await this.d.storage.delete(key).catch(() => undefined);
  }
}
