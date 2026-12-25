import mongoose, { Schema, type Model, type Types } from "mongoose";
import { AUTH_TOKEN_PURPOSES, type AuthTokenPurpose } from "../domain/session";

export interface AuthTokenDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  tokenHash: string;
  purpose: AuthTokenPurpose;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

const authTokenSchema = new Schema<AuthTokenDoc>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    tokenHash: { type: String, required: true },
    purpose: { type: String, enum: AUTH_TOKEN_PURPOSES, required: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { collection: "authTokens", timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
authTokenSchema.index({ tokenHash: 1 }, { unique: true });
authTokenSchema.index({ userId: 1, purpose: 1 });
authTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AuthTokenModel: Model<AuthTokenDoc> =
  (mongoose.models.AuthToken as Model<AuthTokenDoc> | undefined) ?? mongoose.model<AuthTokenDoc>("AuthToken", authTokenSchema);
