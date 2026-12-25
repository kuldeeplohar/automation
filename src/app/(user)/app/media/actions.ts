"use server";

import { runAction } from "@/server/action";
import { container } from "@/server/container";
import { requireActor } from "@/server/session";
import type { MediaItemView } from "@/modules/media/components/types";
import type { MediaView } from "@/modules/media/services/media.service";
import type { ActionResult } from "@/shared/result";

function toView(m: MediaView): MediaItemView {
  return {
    id: m.id,
    kind: m.kind,
    mime: m.mime,
    bytes: m.bytes,
    width: m.width,
    height: m.height,
    durationSec: m.durationSec,
    fps: m.fps,
    videoCodec: m.videoCodec,
    audioCodec: m.audioCodec,
    colorSpace: m.colorSpace,
    originalName: m.originalName,
    convertedFrom: m.convertedFrom,
    previewUrl: m.previewUrl,
    thumbUrl: m.thumbUrl,
    createdAt: m.createdAt.toISOString(),
  };
}

export async function requestUploadAction(input: { fileName: string; contentType: string; bytes: number }) {
  return runAction("media.requestUpload", async () => {
    const { actor } = await requireActor();
    const res = await container().services.media.requestUpload(actor, { fileName: input?.fileName, contentType: input?.contentType, bytes: input?.bytes });
    return { assetId: res.assetId, upload: { url: res.upload.url, method: res.upload.method, headers: res.upload.headers } };
  });
}

export async function completeUploadAction(assetId: string): Promise<ActionResult<MediaItemView>> {
  return runAction("media.completeUpload", async () => {
    const { actor } = await requireActor();
    return toView(await container().services.media.completeUpload(actor, assetId));
  });
}

export async function listMediaAction(input: { cursor: string | null; kind: "image" | "video" | null }) {
  return runAction("media.list", async () => {
    const { actor } = await requireActor();
    const kind = input?.kind === "image" || input?.kind === "video" ? input.kind : undefined;
    const page = await container().services.media.list(actor, { kind }, { cursor: typeof input?.cursor === "string" ? input.cursor : null, limit: 30 });
    return { items: page.items.map(toView), nextCursor: page.nextCursor };
  });
}

export async function cropMediaAction(input: { assetId: string; left: number; top: number; width: number; height: number }): Promise<ActionResult<MediaItemView>> {
  return runAction("media.crop", async () => {
    const { actor } = await requireActor();
    return toView(await container().services.media.crop(actor, { assetId: input?.assetId, left: input?.left, top: input?.top, width: input?.width, height: input?.height }));
  });
}

export async function deleteMediaAction(assetId: string): Promise<ActionResult<undefined>> {
  return runAction("media.delete", async () => {
    const { actor } = await requireActor();
    await container().services.media.delete(actor, assetId);
    return undefined;
  });
}
