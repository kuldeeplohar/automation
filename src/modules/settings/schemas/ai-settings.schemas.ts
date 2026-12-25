import { z } from "zod";

const model = z.string().trim().min(1, "Enter a model name.").max(100).regex(/^[A-Za-z0-9._:-]+$/, "Model names use letters, numbers, dots, dashes and colons.");

export const aiSettingsSchema = z.strictObject({
  textModel: model,
  bulkModel: model,
  imageModel: model,
  moderationModel: model,
  /** Empty keeps the stored key; "CLEAR" removes it (falls back to OPENAI_API_KEY). */
  apiKey: z.string().trim().max(300).optional(),
});
export type AiSettingsInput = z.input<typeof aiSettingsSchema>;
