import { logger } from "@/shared/logger";
import { backoffMs, type Job, type JobOutcome, type JobType } from "../domain/job";
import type { JobQueueRepository } from "../repositories/job.repository";

export type JobHandler = (job: Job) => Promise<JobOutcome>;

export interface JobRunnerOptions {
  workerId: string;
  concurrency: number;
  leaseMs: number;
  pollMs: number;
  now?: () => Date;
  random?: () => number;
}

/** Thrown by handlers for errors that a retry can fix (network, 5xx, rate limit). */
export class RetryableJobError extends Error {
  constructor(message: string, readonly code: string | null = null) {
    super(message);
    this.name = "RetryableJobError";
  }
}

/**
 * Claims jobs with an atomic findOneAndUpdate and a lease, renews the lease
 * with a heartbeat, retries temporary errors with backoff (max attempts per
 * job), and moves jobs that keep failing to the dead-letter list. Several
 * workers can run side by side.
 */
export class JobRunner {
  private running = false;
  private active = new Map<string, Promise<void>>();
  private loop: Promise<void> | null = null;
  private wake: (() => void) | null = null;
  private stopped: Promise<void> = Promise.resolve();
  private signalStop: () => void = () => {};
  private readonly now: () => Date;

  constructor(
    private readonly repo: JobQueueRepository,
    private readonly handlers: Partial<Record<JobType, JobHandler>>,
    private readonly opts: JobRunnerOptions,
  ) {
    this.now = opts.now ?? (() => new Date());
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.stopped = new Promise<void>((resolve) => (this.signalStop = resolve));
    this.loop = this.run();
  }

  /** Stops claiming, waits for running jobs up to `timeoutMs`, then gives the rest back. */
  async stop(timeoutMs = 25_000): Promise<void> {
    this.running = false;
    this.signalStop();
    this.wake?.();
    await this.loop;
    const pending = [...this.active.values()];
    const timeout = new Promise<"timeout">((r) => setTimeout(() => r("timeout"), timeoutMs));
    if ((await Promise.race([Promise.all(pending).then(() => "done" as const), timeout])) === "timeout") {
      for (const jobId of this.active.keys()) await this.repo.release(jobId, this.opts.workerId).catch(() => undefined);
    }
  }

  /** Runs exactly one due job if there is one (used by tests and the loop). */
  async tick(): Promise<boolean> {
    const job = await this.repo.claimNext(this.opts.workerId, this.now(), this.opts.leaseMs);
    if (!job) return false;
    await this.execute(job);
    return true;
  }

  private async run(): Promise<void> {
    while (this.running) {
      if (this.active.size >= this.opts.concurrency) {
        // Wake up when a job finishes or when stop() is called.
        await Promise.race([...this.active.values(), this.stopped]);
        continue;
      }
      let job: Job | null = null;
      try {
        job = await this.repo.claimNext(this.opts.workerId, this.now(), this.opts.leaseMs);
      } catch (err) {
        logger.error({ err }, "Could not claim a job");
      }
      if (!job) {
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, this.opts.pollMs);
          this.wake = () => {
            clearTimeout(t);
            resolve();
          };
        });
        continue;
      }
      const p = this.execute(job).finally(() => this.active.delete(job.id));
      this.active.set(job.id, p);
    }
  }

  private async execute(job: Job): Promise<void> {
    const { workerId, leaseMs } = this.opts;
    const beat = setInterval(() => {
      void this.repo.heartbeat(job.id, workerId, new Date(this.now().getTime() + leaseMs)).catch(() => undefined);
    }, Math.max(1000, Math.floor(leaseMs / 3)));
    const log = logger.child({ jobId: job.id, type: job.type, attempt: job.attempts });
    try {
      const handler = this.handlers[job.type];
      if (!handler) {
        await this.repo.fail(job.id, workerId, { message: `No handler for ${job.type}`, code: "NO_HANDLER", retryable: false, at: this.now() }, true, this.now());
        return;
      }
      let outcome: JobOutcome;
      try {
        outcome = await handler(job);
      } catch (err) {
        const retryable = err instanceof RetryableJobError;
        outcome = retryable
          ? { kind: "retry", error: { message: err.message, code: err.code } }
          : { kind: "fail", error: { message: err instanceof Error ? err.message : "Unknown error", code: "UNHANDLED" } };
        log.error({ err }, "Job handler threw");
      }
      const now = this.now();
      switch (outcome.kind) {
        case "done":
          await this.repo.complete(job.id, workerId, now);
          break;
        case "defer":
          await this.repo.defer(job.id, workerId, outcome.runAt, outcome.reason);
          break;
        case "retry":
          if (job.attempts >= job.maxAttempts) {
            await this.repo.fail(job.id, workerId, { ...outcome.error, retryable: true, at: now }, true, now);
            log.warn("Job moved to dead letters after max attempts");
          } else {
            const delay = outcome.delayMs ?? backoffMs(job.attempts, this.opts.random);
            await this.repo.retry(job.id, workerId, new Date(now.getTime() + delay), { ...outcome.error, retryable: true, at: now });
          }
          break;
        case "fail":
          await this.repo.fail(job.id, workerId, { ...outcome.error, retryable: false, at: now }, false, now);
          break;
      }
    } finally {
      clearInterval(beat);
    }
  }
}
