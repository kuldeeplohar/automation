import mongoose, { Schema, type Model } from "mongoose";

export interface RateLimitDoc {
  _id: string; // `${key}:${windowStart}`
  key: string;
  count: number;
  resetAt: Date;
  expiresAt: Date;
}

const rateLimitSchema = new Schema<RateLimitDoc>(
  {
    _id: { type: String, required: true },
    key: { type: String, required: true },
    count: { type: Number, required: true, default: 0 },
    resetAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
  },
  { collection: "rateLimits", versionKey: false },
);
rateLimitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
rateLimitSchema.index({ key: 1 });

export const RateLimitModel: Model<RateLimitDoc> =
  (mongoose.models.RateLimit as Model<RateLimitDoc> | undefined) ?? mongoose.model<RateLimitDoc>("RateLimit", rateLimitSchema);
