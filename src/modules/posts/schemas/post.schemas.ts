import { z } from "zod";
import { POST_FORMATS } from "@/modules/media/domain/media-rules";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id.");

export const targetInputSchema = z.strictObject({
  socialAccountId: objectId,
  format: z.enum(POST_FORMATS),
  captionOverride: z.string().max(70_000).nullable().optional(),
});

export const saveDraftSchema = z.strictObject({
  postId: objectId.nullable().optional(),
  content: z.string().max(70_000).default(""),
  link: z.string().trim().max(2000).nullable().optional(),
  mediaIds: z.array(objectId).max(10).default([]),
  altText: z.string().max(2000).nullable().optional(),
  targets: z.array(targetInputSchema).max(20).default([]),
  /** Local time in the workspace time zone: "2026-12-24T10:30". */
  scheduledLocal: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).nullable().optional(),
});
export type SaveDraftInput = z.input<typeof saveDraftSchema>;

export const scheduleSchema = z.strictObject({
  postId: objectId,
  scheduledLocal: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose a date and time."),
});
export type ScheduleInput = z.input<typeof scheduleSchema>;

export const postIdSchema = objectId;

export const rangeSchema = z.strictObject({
  from: z.coerce.date(),
  to: z.coerce.date(),
}).refine((v) => v.to > v.from && v.to.getTime() - v.from.getTime() <= 62 * 24 * 3600_000, "Invalid date range.");

export const resolveReviewSchema = z.strictObject({
  targetId: objectId,
  resolution: z.enum(["MARK_PUBLISHED", "RETRY"]),
  permalink: z.url().max(500).nullable().optional(),
  confirm: z.literal(true, { error: "Confirm that you checked the account." }),
});
