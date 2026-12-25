import mongoose, { Schema, type Model, type Types } from "mongoose";

export interface DeletionRequestDoc {
  _id: Types.ObjectId;
  code: string;
  workspaceId: Types.ObjectId;
  /** SHA-256 of the Meta user id: the id itself is not kept. */
  userIdHash: string;
  deletedContacts: number;
  completedAt: Date;
}

const schema = new Schema<DeletionRequestDoc>(
  {
    code: { type: String, required: true },
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    userIdHash: { type: String, required: true },
    deletedContacts: { type: Number, default: 0 },
    completedAt: { type: Date, required: true },
  },
  { collection: "dataDeletionRequests", versionKey: false },
);
schema.index({ code: 1 }, { unique: true });
schema.index({ completedAt: 1 }, { expireAfterSeconds: 365 * 24 * 3600 });

export const DeletionRequestModel: Model<DeletionRequestDoc> =
  (mongoose.models.DeletionRequest as Model<DeletionRequestDoc> | undefined) ?? mongoose.model<DeletionRequestDoc>("DeletionRequest", schema);
