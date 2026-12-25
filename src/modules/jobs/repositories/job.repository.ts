import type { Page, PageRequest } from "@/shared/pagination";
import type { Job, JobErrorInfo, JobStatus, NewJob } from "../domain/job";

/**
 * Jobs are infrastructure, so this repository is system-level and named as
 * such. Tenant-facing calls (cancel a post's jobs) still filter by workspace.
 */
export interface JobQueueRepository {
  /** Inserts once per idempotency key; returns the existing job on a repeat. */
  enqueue(job: NewJob): Promise<{ job: Job; created: boolean }>;
  /** Atomically claims the next due job, or a running job whose lease expired. */
  claimNext(workerId: string, now: Date, leaseMs: number): Promise<Job | null>;
  heartbeat(jobId: string, workerId: string, lockedUntil: Date): Promise<boolean>;
  complete(jobId: string, workerId: string, now: Date): Promise<void>;
  retry(jobId: string, workerId: string, runAt: Date, error: JobErrorInfo): Promise<void>;
  defer(jobId: string, workerId: string, runAt: Date, reason: string): Promise<void>;
  fail(jobId: string, workerId: string, error: JobErrorInfo, dead: boolean, now: Date): Promise<void>;
  /** Graceful shutdown: give the job back without counting the attempt. */
  release(jobId: string, workerId: string): Promise<void>;
  cancelForPost(workspaceId: string, postId: string): Promise<number>;
  pauseForConnection(connectionId: string): Promise<number>;
  resumeForConnection(connectionId: string, now: Date): Promise<number>;
  findById(jobId: string): Promise<Job | null>;
  list(filter: { status?: JobStatus[] }, page: PageRequest): Promise<Page<Job>>;
  countByStatus(): Promise<Partial<Record<JobStatus, number>>>;
  requeue(jobId: string, now: Date): Promise<boolean>;
  deleteForWorkspace(workspaceId: string): Promise<void>;
}
