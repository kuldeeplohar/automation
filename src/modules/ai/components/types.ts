import type { MediaItemView } from "@/modules/media/components/types";
import type { ActionResult } from "@/shared/result";
import type { ContentPart, Variant } from "../domain/generation";

export interface StudioActions {
  generate: (input: {
    templateId: string | null;
    topic: string | null;
    variables: Record<string, string>;
    platforms: Array<"FACEBOOK" | "INSTAGRAM">;
    format: string;
    variants: number;
    language: string | null;
    tone: string | null;
  }) => Promise<ActionResult<{ generationId: string; variants: Variant[]; warnings: string[] }>>;
  regeneratePart: (input: { generationId: string; variantIndex: number; part: ContentPart; instruction: string | null }) => Promise<ActionResult<{ variant: Variant; warnings: string[] }>>;
  generateImage: (input: { prompt: string; overlayText: string | null; addLogo: boolean; shape: "square" | "portrait" | "landscape" }) => Promise<ActionResult<MediaItemView>>;
  useVariant: (input: { content: string; igCaption: string; altText: string; mediaIds: string[]; targets: Array<{ socialAccountId: string; format: string }> }) => Promise<ActionResult<{ postId: string }>>;
}
