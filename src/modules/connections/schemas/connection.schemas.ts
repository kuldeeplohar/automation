import { z } from "zod";
import { WIZARD_STEPS } from "../domain/connection";
import { FEATURES } from "../domain/features";

export const checklistSchema = z.strictObject({
  bmAdmin: z.boolean(),
  page: z.boolean(),
  igProfessional: z.boolean(),
});
export type ChecklistInput = z.input<typeof checklistSchema>;

export const featuresSchema = z.strictObject({
  features: z.array(z.enum(FEATURES)).min(1, "Turn on at least one feature.").max(FEATURES.length),
});
export type FeaturesInput = z.input<typeof featuresSchema>;

export const credentialsSchema = z.strictObject({
  appId: z
    .string()
    .trim()
    .min(1, "Enter your App ID.")
    .regex(/^\d{5,25}$/, "The App ID is a number, shown at the top of your app's dashboard."),
  appSecret: z.string().trim().min(1, "Enter your App Secret.").max(200, "That does not look like an App Secret."),
  accessToken: z
    .string()
    .trim()
    .min(1, "Paste the System User token.")
    .max(4000, "That token is too long.")
    .regex(/^\S+$/, "The token should not contain spaces or line breaks."),
});
export type CredentialsInput = z.input<typeof credentialsSchema>;

export const tokenUpdateSchema = z.strictObject({ accessToken: credentialsSchema.shape.accessToken });
export type TokenUpdateInput = z.input<typeof tokenUpdateSchema>;

const graphId = z.string().regex(/^\d{1,30}$/, "Invalid id.");

export const selectAssetsSchema = z
  .strictObject({
    pageIds: z.array(graphId).max(100),
    instagramIds: z.array(graphId).max(100),
  })
  .refine((v) => v.pageIds.length + v.instagramIds.length > 0, { message: "Choose at least one Page or Instagram account.", path: ["pageIds"] });
export type SelectAssetsInput = z.input<typeof selectAssetsSchema>;

export const stepSchema = z.enum(WIZARD_STEPS);

export const declareAdvancedAccessSchema = z.strictObject({
  accountId: z.string().regex(/^[a-f\d]{24}$/i),
  feature: z.enum(FEATURES),
  confirm: z.literal(true, { error: "Confirm that Meta approved Advanced Access for this app." }),
});
export type DeclareAdvancedAccessInput = z.input<typeof declareAdvancedAccessSchema>;
