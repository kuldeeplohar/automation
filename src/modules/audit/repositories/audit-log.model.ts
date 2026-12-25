import mongoose, { Schema, type Model, type Types } from "mongoose";

export interface AuditLogDoc {
  _id: Types.ObjectId;
  actorId: Types.ObjectId | null;
  workspaceId: Types.ObjectId | null;
  action: string;
  target: { type: string; id: string } | null;
  ip: string | null;
  metadata: Record<string, string | number | boolean | null>;
  createdAt: Date;
}

const auditLogSchema = new Schema<AuditLogDoc>(
  {
    actorId: { type: Schema.Types.ObjectId, default: null },
    workspaceId: { type: Schema.Types.ObjectId, default: null },
    action: { type: String, required: true, maxlength: 100 },
    target: { type: new Schema({ type: String, id: String }, { _id: false }), default: null },
    ip: { type: String, default: null },
    metadata: { type: Schema.Types.Mixed, default: () => ({}) },
  },
  { collection: "auditLogs", timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
auditLogSchema.index({ workspaceId: 1, createdAt: -1, _id: -1 });
auditLogSchema.index({ actorId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ createdAt: -1, _id: -1 });

export const AuditLogModel: Model<AuditLogDoc> =
  (mongoose.models.AuditLog as Model<AuditLogDoc> | undefined) ?? mongoose.model<AuditLogDoc>("AuditLog", auditLogSchema);
