import { z } from "zod";
import { MEDIA_RULES } from "../domain/media-rules";

const ACCEPTED = [...MEDIA_RULES.upload.imageMimes, ...MEDIA_RULES.upload.videoMimes] as const;

export const requestUploadSchema = z
  .strictObject({
    fileName: z.string().trim().min(1).max(200),
    contentType: z.enum(ACCEPTED, { error: "Upload a JPEG, PNG or WebP image, or an MP4 or MOV video. SVG is not allowed." }),
    bytes: z.number().int().positive(),
  })
  .superRefine((v, ctx) => {
    const isImage = v.contentType.startsWith("image/");
    const max = isImage ? MEDIA_RULES.upload.maxImageUploadBytes : MEDIA_RULES.upload.maxVideoUploadBytes;
    if (v.bytes > max) ctx.addIssue({ code: "custom", path: ["bytes"], message: `This file is too large. The limit is ${Math.round(max / (1024 * 1024))} MB.` });
  });
export type RequestUploadInput = z.input<typeof requestUploadSchema>;

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id.");

export const cropSchema = z.strictObject({
  assetId: objectId,
  left: z.number().min(0),
  top: z.number().min(0),
  width: z.number().positive(),
  height: z.number().positive(),
});
export type CropInput = z.input<typeof cropSchema>;

export const assetIdSchema = objectId;
