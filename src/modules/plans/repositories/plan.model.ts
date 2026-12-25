import mongoose, { Schema, type Model, type Types } from "mongoose";
import type { PlanLimits } from "../domain/plan";

export interface PlanDoc {
  _id: Types.ObjectId;
  slug: string;
  name: string;
  isDefault: boolean;
  active: boolean;
  limits: PlanLimits;
  createdAt: Date;
  updatedAt: Date;
}

const limitsSchema = new Schema<PlanLimits>(
  {
    accounts: { type: Number, default: null },
    postsPerMonth: { type: Number, default: null },
    aiTextPerMonth: { type: Number, default: null },
    aiImagesPerMonth: { type: Number, default: null },
    automations: { type: Number, default: null },
    storageBytes: { type: Number, default: null },
  },
  { _id: false },
);

const planSchema = new Schema<PlanDoc>(
  {
    slug: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    isDefault: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
    limits: { type: limitsSchema, required: true },
  },
  { collection: "plans", timestamps: true, versionKey: false },
);
planSchema.index({ slug: 1 }, { unique: true });
// At most one default plan.
planSchema.index({ isDefault: 1 }, { unique: true, partialFilterExpression: { isDefault: true } });

export const PlanModel: Model<PlanDoc> =
  (mongoose.models.Plan as Model<PlanDoc> | undefined) ?? mongoose.model<PlanDoc>("Plan", planSchema);
