import { z } from "zod";
import { POST_FORMATS } from "@/modules/media/domain/media-rules";
import { AI_LANGUAGES, CONTENT_PARTS } from "../domain/generation";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id.");

export const generateSchema = z
  .strictObject({
    templateId: objectId.nullable().optional(),
    topic: z.string().trim().max(1000).nullable().optional(),
    variables: z.record(z.string().max(40), z.string().max(1000)).default({}),
    platforms: z.array(z.enum(["FACEBOOK", "INSTAGRAM"])).min(1, "Choose at least one platform.").max(2),
    format: z.enum(POST_FORMATS),
    variants: z.number().int().min(1).max(3).default(1),
    language: z.enum(AI_LANGUAGES).nullable().optional(),
    tone: z.string().trim().max(60).nullable().optional(),
  })
  .refine((v) => !!v.templateId || !!v.topic?.trim(), { message: "Pick a template or write a topic.", path: ["topic"] });
export type GenerateInput = z.input<typeof generateSchema>;

export const regeneratePartSchema = z.strictObject({
  generationId: objectId,
  variantIndex: z.number().int().min(0).max(2),
  part: z.enum(CONTENT_PARTS),
  instruction: z.string().trim().max(300).nullable().optional(),
});

export const generateImageSchema = z.strictObject({
  prompt: z.string().trim().min(5, "Describe the image.").max(2000),
  overlayText: z.string().trim().max(120).nullable().optional(),
  addLogo: z.boolean().default(false),
  shape: z.enum(["square", "portrait", "landscape"]).default("square"),
});
