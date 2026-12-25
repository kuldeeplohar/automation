import { z } from "zod";

const words = z.array(z.string().trim().min(1).max(60)).max(50);

export const brandProfileSchema = z.strictObject({
  businessName: z.string().trim().max(120).default(""),
  industry: z.string().trim().max(120).default(""),
  products: z.string().trim().max(2000).default(""),
  audience: z.string().trim().max(500).default(""),
  tone: z.string().trim().max(120).default(""),
  language: z.enum(["hindi", "hinglish", "english"]).default("hinglish"),
  colours: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use colours like #0f766e.")).max(6).default([]),
  logoMediaId: z.string().regex(/^[a-f\d]{24}$/i).nullable().default(null),
  bannedWords: words.default([]),
  requiredDisclaimers: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
});
export type BrandProfileInput = z.input<typeof brandProfileSchema>;

export const workspaceSettingsSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  timezone: z.string().trim().min(1).max(64),
});
