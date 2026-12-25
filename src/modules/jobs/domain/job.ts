export const JOB_STATUSES = ["QUEUED", "RUNNING", "SUCCEEDED", "FAILED", "DEAD", "CANCELLED", "PAUSED"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const JOB_TYPES = ["publish.target", "webhook.process", "health.check", "autopilot.generate", "automation.run"] as const;
export type JobType = (typeof JOB_TYPES)[number];

export interface JobErrorInfo {
  message: string;
  code: string | null;
  retryable: boolean;
  at: Date;
}

export interface Job {
  id: string;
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
  workspaceId: string | null;
  connectionId: string | null;
  postId: string | null;
  finishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewJob {
  type: JobType;
  payload: Record<string, unknown>;
  runAt: Date;
  idempotencyKey: string;
  maxAttempts?: number;
  workspaceId?: string | null;
  connectionId?: string | null;
  postId?: string | null;
}

export const DEFAULT_MAX_ATTEMPTS = 5;

/** Exponential backoff with ±20% jitter: 30 s, 60 s, 2 min, 4 min … capped at 1 hour. */
export function backoffMs(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(30_000 * 2 ** Math.max(0, attempt - 1), 3_600_000);
  return Math.round(base * (0.8 + random() * 0.4));
}

/** What a job handler tells the runner. */
export type JobOutcome =
  | { kind: "done" }
  | { kind: "retry"; error: Omit<JobErrorInfo, "at" | "retryable">; delayMs?: number }
  | { kind: "fail"; error: Omit<JobErrorInfo, "at" | "retryable"> }
  /** Try later without using up an attempt (rate limits, media still processing). */
  | { kind: "defer"; runAt: Date; reason: string };
