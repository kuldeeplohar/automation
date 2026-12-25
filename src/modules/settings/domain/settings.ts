export interface AiSettings {
  textModel: string;
  bulkModel: string;
  imageModel: string;
  moderationModel: string;
  /** Last 4 characters only; the key itself is encrypted at rest. */
  keyMask: string | null;
  keySource: "settings" | "env" | "none";
  updatedAt: Date | null;
}

/** Defaults from the product spec; admins change them in Admin → AI settings. Never hardcoded in calls. */
export const DEFAULT_AI_MODELS = {
  textModel: "gpt-6.1-terra",
  bulkModel: "gpt-6-luna",
  imageModel: "gpt-image-2.6-flare",
  moderationModel: "omni-moderation-latest",
} as const;
