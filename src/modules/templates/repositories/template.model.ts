import mongoose, { Schema, type Model, type Types } from "mongoose";
import type { TemplateVariable } from "../domain/template-syntax";

export interface TemplateDoc {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  name: string;
  body: string;
  variables: TemplateVariable[];
  defaults: Record<string, string>;
  createdAt: Date;
  updatedAt: Date;
}

const templateSchema = new Schema<TemplateDoc>(
  {
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, maxlength: 80 },
    body: { type: String, required: true, maxlength: 10_000 },
    variables: { type: Schema.Types.Mixed, default: () => [] },
    defaults: { type: Schema.Types.Mixed, default: () => ({}) },
  },
  { collection: "templates", timestamps: true, versionKey: false, minimize: false },
);
templateSchema.index({ workspaceId: 1, updatedAt: -1 });
templateSchema.index({ workspaceId: 1, name: 1 }, { unique: true });

export const TemplateModel: Model<TemplateDoc> =
  (mongoose.models.Template as Model<TemplateDoc> | undefined) ?? mongoose.model<TemplateDoc>("Template", templateSchema);
