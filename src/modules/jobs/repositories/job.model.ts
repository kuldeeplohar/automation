import mongoose, { Schema, type Model, type Types } from "mongoose";
import { JOB_STATUSES, JOB_TYPES, type JobErrorInfo, type JobStatus, type JobType } from "../domain/job";

export interface JobDoc {
  _id: Types.ObjectId;
  type: JobType;
  payload: Record<string, unknown>;
  runAt: Date;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  lockedBy: string | null;
  lockedUntil: Date | null;
  idempotencyKey: string;
  lastError: JobErrorInfo | null;
  workspaceId: Types.ObjectId | null;
  connectionId: Types.ObjectId | null;
  postId: Types.ObjectId | null;
  finishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const jobSchema = new Schema<JobDoc>(
  {
    type: { type: String, enum: JOB_TYPES, required: true },
    payload: { type: Schema.Types.Mixed, required: true, default: () => ({}) },
    runAt: { type: Date, required: true },
    status: { type: String, enum: JOB_STATUSES, required: true, default: "QUEUED" },
    attempts: { type: Number, required: true, default: 0 },
    maxAttempts: { type: Number, required: true, default: 5 },
    lockedBy: { type: String, default: null },
    lockedUntil: { type: Date, default: null },
    idempotencyKey: { type: String, required: true },
    lastError: { type: Schema.Types.Mixed, default: null },
    workspaceId: { type: Schema.Types.ObjectId, default: null },
    connectionId: { type: Schema.Types.ObjectId, default: null },
    postId: { type: Schema.Types.ObjectId, default: null },
    finishedAt: { type: Date, default: null },
  },
  { collection: "jobs", timestamps: true, versionKey: false, minimize: false },
);
jobSchema.index({ idempotencyKey: 1 }, { unique: true });
jobSchema.index({ status: 1, runAt: 1 });
jobSchema.index({ status: 1, lockedUntil: 1 });
jobSchema.index({ workspaceId: 1, postId: 1, status: 1 });
jobSchema.index({ connectionId: 1, status: 1 });
// Finished jobs are kept 30 days.
jobSchema.index({ finishedAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600, partialFilterExpression: { status: { $eq: "SUCCEEDED" } } });

export const JobModel: Model<JobDoc> = (mongoose.models.Job as Model<JobDoc> | undefined) ?? mongoose.model<JobDoc>("Job", jobSchema);
