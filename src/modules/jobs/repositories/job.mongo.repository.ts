import { mongo } from "mongoose";
import { toObjectId } from "@/shared/db/ids";
import { clampLimit, decodeCursor, toPage, type Page, type PageRequest } from "@/shared/pagination";
import { DEFAULT_MAX_ATTEMPTS, type Job, type JobErrorInfo, type JobStatus, type NewJob } from "../domain/job";
import { JobModel, type JobDoc } from "./job.model";
import type { JobQueueRepository } from "./job.repository";

function toJob(d: JobDoc): Job {
  return {
    id: d._id.toHexString(),
    type: d.type,
    payload: d.payload ?? {},
    runAt: d.runAt,
    status: d.status,
    attempts: d.attempts,
    maxAttempts: d.maxAttempts,
    lockedBy: d.lockedBy ?? null,
    lockedUntil: d.lockedUntil ?? null,
    idempotencyKey: d.idempotencyKey,
    lastError: d.lastError ? { ...d.lastError, at: new Date(d.lastError.at) } : null,
    workspaceId: d.workspaceId ? d.workspaceId.toHexString() : null,
    connectionId: d.connectionId ? d.connectionId.toHexString() : null,
    postId: d.postId ? d.postId.toHexString() : null,
    finishedAt: d.finishedAt ?? null,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}

const owned = (jobId: string, workerId: string) => {
  const id = toObjectId(jobId);
  return id ? { _id: id, lockedBy: workerId, status: "RUNNING" as const } : null;
};

export class MongoJobQueueRepository implements JobQueueRepository {
  async enqueue(job: NewJob): Promise<{ job: Job; created: boolean }> {
    try {
      const doc = await JobModel.create({
        type: job.type,
        payload: job.payload,
        runAt: job.runAt,
        idempotencyKey: job.idempotencyKey,
        maxAttempts: job.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
        workspaceId: toObjectId(job.workspaceId ?? null),
        connectionId: toObjectId(job.connectionId ?? null),
        postId: toObjectId(job.postId ?? null),
      });
      return { job: toJob(doc.toObject()), created: true };
    } catch (err) {
      if (err instanceof mongo.MongoServerError && err.code === 11000) {
        const existing = await JobModel.findOne({ idempotencyKey: job.idempotencyKey }).lean<JobDoc>();
        if (existing) return { job: toJob(existing), created: false };
      }
      throw err;
    }
  }

  async claimNext(workerId: string, now: Date, leaseMs: number): Promise<Job | null> {
    const d = await JobModel.findOneAndUpdate(
      {
        $or: [
          { status: "QUEUED", runAt: { $lte: now } },
          // Stale lock: the worker that held it died or hung.
          { status: "RUNNING", lockedUntil: { $lt: now } },
        ],
      },
      { $set: { status: "RUNNING", lockedBy: workerId, lockedUntil: new Date(now.getTime() + leaseMs) }, $inc: { attempts: 1 } },
      { sort: { runAt: 1 }, returnDocument: "after" },
    ).lean<JobDoc>();
    return d ? toJob(d) : null;
  }

  async heartbeat(jobId: string, workerId: string, lockedUntil: Date): Promise<boolean> {
    const filter = owned(jobId, workerId);
    if (!filter) return false;
    return (await JobModel.updateOne(filter, { $set: { lockedUntil } })).modifiedCount === 1;
  }

  async complete(jobId: string, workerId: string, now: Date): Promise<void> {
    const filter = owned(jobId, workerId);
    if (!filter) return;
    await JobModel.updateOne(filter, { $set: { status: "SUCCEEDED", lockedBy: null, lockedUntil: null, finishedAt: now, lastError: null } });
  }

  async retry(jobId: string, workerId: string, runAt: Date, error: JobErrorInfo): Promise<void> {
    const filter = owned(jobId, workerId);
    if (!filter) return;
    await JobModel.updateOne(filter, { $set: { status: "QUEUED", lockedBy: null, lockedUntil: null, runAt, lastError: error } });
  }

  async defer(jobId: string, workerId: string, runAt: Date, reason: string): Promise<void> {
    const filter = owned(jobId, workerId);
    if (!filter) return;
    await JobModel.updateOne(filter, {
      $set: { status: "QUEUED", lockedBy: null, lockedUntil: null, runAt, lastError: { message: reason, code: "DEFERRED", retryable: true, at: new Date() } },
      $inc: { attempts: -1 },
    });
  }

  async fail(jobId: string, workerId: string, error: JobErrorInfo, dead: boolean, now: Date): Promise<void> {
    const filter = owned(jobId, workerId);
    if (!filter) return;
    await JobModel.updateOne(filter, { $set: { status: dead ? "DEAD" : "FAILED", lockedBy: null, lockedUntil: null, lastError: error, finishedAt: now } });
  }

  async release(jobId: string, workerId: string): Promise<void> {
    const filter = owned(jobId, workerId);
    if (!filter) return;
    await JobModel.updateOne(filter, { $set: { status: "QUEUED", lockedBy: null, lockedUntil: null }, $inc: { attempts: -1 } });
  }

  async cancelForPost(workspaceId: string, postId: string): Promise<number> {
    const ws = toObjectId(workspaceId);
    const post = toObjectId(postId);
    if (!ws || !post) return 0;
    const res = await JobModel.updateMany({ workspaceId: ws, postId: post, status: { $in: ["QUEUED", "PAUSED"] } }, { $set: { status: "CANCELLED", finishedAt: new Date() } });
    return res.modifiedCount;
  }

  async pauseForConnection(connectionId: string): Promise<number> {
    const conn = toObjectId(connectionId);
    if (!conn) return 0;
    return (await JobModel.updateMany({ connectionId: conn, status: "QUEUED" }, { $set: { status: "PAUSED" } })).modifiedCount;
  }

  async resumeForConnection(connectionId: string, now: Date): Promise<number> {
    const conn = toObjectId(connectionId);
    if (!conn) return 0;
    return (await JobModel.updateMany({ connectionId: conn, status: "PAUSED" }, [{ $set: { status: "QUEUED", runAt: { $max: ["$runAt", now] } } }], { updatePipeline: true })).modifiedCount;
  }

  async findById(jobId: string): Promise<Job | null> {
    const id = toObjectId(jobId);
    if (!id) return null;
    const d = await JobModel.findById(id).lean<JobDoc>();
    return d ? toJob(d) : null;
  }

  async list(filter: { status?: JobStatus[] }, page: PageRequest): Promise<Page<Job>> {
    const limit = clampLimit(page.limit);
    const query: Record<string, unknown> = {};
    if (filter.status?.length) query.status = { $in: filter.status };
    const c = decodeCursor(page.cursor);
    if (c && typeof c.v === "string") {
      const at = new Date(c.v);
      query.$or = [{ updatedAt: { $lt: at } }, { updatedAt: at, _id: { $lt: toObjectId(c.id) } }];
    }
    const rows = await JobModel.find(query).sort({ updatedAt: -1, _id: -1 }).limit(limit + 1).lean<JobDoc[]>();
    return toPage(rows.map(toJob), limit, (j) => ({ v: j.updatedAt.toISOString(), id: j.id }));
  }

  async countByStatus(): Promise<Partial<Record<JobStatus, number>>> {
    const rows = await JobModel.aggregate<{ _id: JobStatus; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }]);
    return Object.fromEntries(rows.map((r) => [r._id, r.n]));
  }

  async requeue(jobId: string, now: Date): Promise<boolean> {
    const id = toObjectId(jobId);
    if (!id) return false;
    const res = await JobModel.updateOne({ _id: id, status: { $in: ["DEAD", "FAILED"] } }, { $set: { status: "QUEUED", runAt: now, attempts: 0, finishedAt: null } });
    return res.modifiedCount === 1;
  }

  async deleteForWorkspace(workspaceId: string): Promise<void> {
    const ws = toObjectId(workspaceId);
    if (!ws) return;
    await JobModel.deleteMany({ workspaceId: ws });
  }
}
