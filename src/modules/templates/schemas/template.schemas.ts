import { z } from "zod";
import { MAX_TEMPLATE_LENGTH } from "../domain/template-syntax";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id.");

export const saveTemplateSchema = z.strictObject({
  templateId: objectId.nullable().optional(),
  name: z.string().trim().min(1, "Give the template a name.").max(80, "Name is too long."),
  body: z.string().min(1, "Write the template.").max(MAX_TEMPLATE_LENGTH),
  defaults: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,39}$/), z.string().max(500)).default({}),
});
export type SaveTemplateInput = z.input<typeof saveTemplateSchema>;

export const templateIdSchema = objectId;
