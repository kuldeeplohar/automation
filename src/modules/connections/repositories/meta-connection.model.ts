import mongoose, { Schema, type Model, type Types } from "mongoose";
import { CONNECTION_STATUSES, type ConnectionStatus, type WizardState } from "../domain/connection";

export interface MetaConnectionDoc {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  connector: "FACEBOOK_SYSTEM_USER";
  graphVersion: string;
  appId: string | null;
  appSecretEnc: string | null;
  appSecretMask: string | null;
  tokenEnc: string | null;
  tokenMask: string | null;
  verifyTokenEnc: string;
  webhookKey: string;
  scopes: string[];
  tokenExpiresAt: Date | null;
  systemUserId: string | null;
  status: ConnectionStatus;
  statusReason: string | null;
  /** true for the workspace's one non-disconnected connection. */
  current: boolean;
  lastCheckedAt: Date | null;
  wizard: WizardState;
  createdAt: Date;
  updatedAt: Date;
}

const metaConnectionSchema = new Schema<MetaConnectionDoc>(
  {
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    connector: { type: String, enum: ["FACEBOOK_SYSTEM_USER"], required: true, default: "FACEBOOK_SYSTEM_USER" },
    graphVersion: { type: String, required: true },
    appId: { type: String, default: null },
    appSecretEnc: { type: String, default: null },
    appSecretMask: { type: String, default: null },
    tokenEnc: { type: String, default: null },
    tokenMask: { type: String, default: null },
    verifyTokenEnc: { type: String, required: true },
    webhookKey: { type: String, required: true },
    scopes: { type: [String], default: [] },
    tokenExpiresAt: { type: Date, default: null },
    systemUserId: { type: String, default: null },
    status: { type: String, enum: CONNECTION_STATUSES, required: true, default: "DRAFT" },
    statusReason: { type: String, default: null },
    current: { type: Boolean, required: true, default: true },
    lastCheckedAt: { type: Date, default: null },
    wizard: { type: Schema.Types.Mixed, required: true },
  },
  { collection: "metaConnections", timestamps: true, versionKey: false, minimize: false },
);
metaConnectionSchema.index({ webhookKey: 1 }, { unique: true });
metaConnectionSchema.index({ workspaceId: 1 }, { unique: true, partialFilterExpression: { current: true } });
metaConnectionSchema.index({ status: 1, lastCheckedAt: 1 });

export const MetaConnectionModel: Model<MetaConnectionDoc> =
  (mongoose.models.MetaConnection as Model<MetaConnectionDoc> | undefined) ??
  mongoose.model<MetaConnectionDoc>("MetaConnection", metaConnectionSchema);
