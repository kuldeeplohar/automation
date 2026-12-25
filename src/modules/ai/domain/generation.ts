import { z } from "zod";

export const AI_LANGUAGES = ["english", "hindi", "hinglish"] as const;
export type AiLanguage = (typeof AI_LANGUAGES)[number];

export const CONTENT_PARTS = ["hook", "caption", "hashtags", "callToAction", "altText", "imagePrompt"] as const;
export type ContentPart = (typeof CONTENT_PARTS)[number];

/** One generated variant. Zod validates the model's JSON even though the request used a strict schema. */
export const variantSchema = z.object({
  hook: z.string().max(300),
  caption: z.string().max(2200),
  hashtags: z.array(z.string().max(100)).max(60),
  callToAction: z.string().max(300),
  altText: z.string().max(1000),
  imagePrompt: z.string().max(2000),
  instagramCaption: z.string().max(3000),
  facebookCaption: z.string().max(5000),
  /** Facts the brief needed but did not give (the AI must not invent them). */
  missingFacts: z.array(z.string().max(200)).max(20),
});
export type Variant = z.infer<typeof variantSchema>;

export const generationOutputSchema = z.object({ variants: z.array(variantSchema).min(1).max(3) });

/** Strict JSON schema sent to the Responses API (every field required, no extra keys). */
export const GENERATION_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["variants"],
  properties: {
    variants: {
      type: "array",
      minItems: 1,
      maxItems: 3,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["hook", "caption", "hashtags", "callToAction", "altText", "imagePrompt", "instagramCaption", "facebookCaption", "missingFacts"],
        properties: {
          hook: { type: "string", description: "First line that stops the scroll." },
          caption: { type: "string", description: "Main caption without hashtags." },
          hashtags: { type: "array", items: { type: "string" }, description: "Hashtags without the # sign." },
          callToAction: { type: "string" },
          altText: { type: "string", description: "Plain description of the image for screen readers." },
          imagePrompt: { type: "string", description: "Prompt for an image model. Must not ask for any text, letters or logos in the image." },
          instagramCaption: { type: "string", description: "Full Instagram caption: hook, caption, call to action and hashtags." },
          facebookCaption: { type: "string", description: "Full Facebook post text." },
          missingFacts: { type: "array", items: { type: "string" }, description: "Facts needed but not supplied." },
        },
      },
    },
  },
} as const;

export const partJsonSchema = (part: ContentPart) => ({
  type: "object",
  additionalProperties: false,
  required: ["value"],
  properties: { value: part === "hashtags" ? { type: "array", items: { type: "string" } } : { type: "string" } },
});

export interface AiGeneration {
  id: string;
  workspaceId: string;
  type: "TEXT" | "PART" | "IMAGE" | "AUTOPILOT";
  status: "SUCCEEDED" | "FAILED" | "BLOCKED";
  model: string;
  input: Record<string, unknown>;
  output: { variants?: Variant[]; part?: { name: ContentPart; value: string | string[] }; mediaId?: string } | null;
  tokens: { input: number; output: number };
  error: string | null;
  createdBy: string | null;
  createdAt: Date;
}
