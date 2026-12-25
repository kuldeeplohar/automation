"use server";

import type { MediaItemView } from "@/modules/media/components/types";
import type { ContentPart, Variant } from "@/modules/ai/domain/generation";
import { runAction } from "@/server/action";
import { container } from "@/server/container";
import { requireActor } from "@/server/session";
import type { ActionResult } from "@/shared/result";

export async function generateAction(input: {
  templateId: string | null;
  topic: string | null;
  variables: Record<string, string>;
  platforms: Array<"FACEBOOK" | "INSTAGRAM">;
  format: string;
  variants: number;
  language: string | null;
  tone: string | null;
}): Promise<ActionResult<{ generationId: string; variants: Variant[]; warnings: string[] }>> {
  return runAction("ai.generate", async () => {
    const { actor } = await requireActor();
    return container().services.ai.generate(actor, {
      templateId: input?.templateId || null,
      topic: input?.topic || null,
      variables: input?.variables ?? {},
      platforms: input?.platforms,
      format: input?.format,
      variants: input?.variants,
      language: input?.language || null,
      tone: input?.tone || null,
    });
  });
}

export async function regeneratePartAction(input: { generationId: string; variantIndex: number; part: ContentPart; instruction: string | null }) {
  return runAction("ai.regeneratePart", async () => {
    const { actor } = await requireActor();
    return container().services.ai.regeneratePart(actor, { generationId: input?.generationId, variantIndex: input?.variantIndex, part: input?.part, instruction: input?.instruction || null });
  });
}

export async function generateImageAction(input: { prompt: string; overlayText: string | null; addLogo: boolean; shape: "square" | "portrait" | "landscape" }): Promise<ActionResult<MediaItemView>> {
  return runAction("ai.generateImage", async () => {
    const { actor } = await requireActor();
    const m = await container().services.ai.generateImage(actor, { prompt: input?.prompt, overlayText: input?.overlayText || null, addLogo: !!input?.addLogo, shape: input?.shape });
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
  });
}

/** Creates an AI-sourced draft; it then goes through the same composer and validation as manual posts. */
export async function useVariantAction(input: { content: string; igCaption: string; altText: string; mediaIds: string[]; targets: Array<{ socialAccountId: string; format: string }> }): Promise<ActionResult<{ postId: string }>> {
  return runAction("ai.useVariant", async () => {
    const { actor } = await requireActor();
    const post = await container().services.posts.saveDraft(
      actor,
      {
        content: input?.content ?? "",
        altText: input?.altText || null,
        mediaIds: input?.mediaIds ?? [],
        targets: (input?.targets ?? []).map((t) => ({ socialAccountId: t?.socialAccountId, format: t?.format, captionOverride: String(t?.format).startsWith("IG_") ? (input?.igCaption ?? null) : null })),
      },
      "AI",
    );
    return { postId: post.id };
  });
}
