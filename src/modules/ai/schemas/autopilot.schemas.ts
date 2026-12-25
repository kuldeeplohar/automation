import { z } from "zod";
import { POST_FORMATS } from "@/modules/media/domain/media-rules";
import { AI_LANGUAGES } from "../domain/generation";

export const autopilotSchema = z
  .strictObject({
    enabled: z.boolean(),
    topics: z.array(z.string().trim().min(3).max(300)).max(30),
    days: z.array(z.number().int().min(0).max(6)).max(7),
    times: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use times like 11:00.")).min(1, "Add at least one time.").max(4),
    targets: z.array(z.strictObject({ socialAccountId: z.string().regex(/^[a-f\d]{24}$/i), format: z.enum(POST_FORMATS) })).max(10),
    mode: z.enum(["REQUIRE_APPROVAL", "AUTO_PUBLISH"]),
    dailyCap: z.number().int().min(1).max(10),
    language: z.enum(AI_LANGUAGES).nullable(),
    /** Automatic publishing needs this explicit confirmation. */
    confirmAutoPublish: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.enabled && !v.topics.length) ctx.addIssue({ code: "custom", path: ["topics"], message: "Add at least one topic." });
    if (v.enabled && !v.days.length) ctx.addIssue({ code: "custom", path: ["days"], message: "Choose at least one day." });
    if (v.enabled && !v.targets.length) ctx.addIssue({ code: "custom", path: ["targets"], message: "Choose at least one account." });
    if (v.mode === "AUTO_PUBLISH" && v.confirmAutoPublish !== true) {
      ctx.addIssue({ code: "custom", path: ["confirmAutoPublish"], message: "Confirm that posts may go out without your approval." });
    }
  });
export type AutopilotInput = z.input<typeof autopilotSchema>;
