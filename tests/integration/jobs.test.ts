import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { JobModel } from "@/modules/jobs/repositories/job.model";
import { MongoJobQueueRepository } from "@/modules/jobs/repositories/job.mongo.repository";
import { JobRunner, RetryableJobError, type JobHandler } from "@/modules/jobs/services/job-runner";
import { newId } from "@/shared/db/ids";
import { clearDb, connectTestDb, disconnectTestDb } from "../support/db";

const repo = new MongoJobQueueRepository();
let now = new Date("2026-12-23T10:00:00Z");
const clock = () => new Date(now);

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(async () => {
  await clearDb();
  now = new Date("2026-12-23T10:00:00Z");
});

const runner = (id: string, handler: JobHandler, leaseMs = 60_000) =>
  new JobRunner(repo, { "publish.target": handler }, { workerId: id, concurrency: 1, leaseMs, pollMs: 10, now: clock, random: () => 0.5 });

describe("job queue", () => {
  it("enqueues once per idempotency key", async () => {
    const a = await repo.enqueue({ type: "publish.target", payload: { n: 1 }, runAt: now, idempotencyKey: "k1" });
    const b = await repo.enqueue({ type: "publish.target", payload: { n: 2 }, runAt: now, idempotencyKey: "k1" });
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.job.id).toBe(a.job.id);
    expect(await JobModel.countDocuments()).toBe(1);
  });

  it("two workers racing for one job: exactly one runs it", async () => {
    await repo.enqueue({ type: "publish.target", payload: {}, runAt: now, idempotencyKey: "race" });
    let runs = 0;
    const handler: JobHandler = async () => {
      runs += 1;
      return { kind: "done" };
    };
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => runner(`w${i}`, handler).tick()));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(runs).toBe(1);
    expect((await JobModel.findOne())?.status).toBe("SUCCEEDED");
  });

  it("does not run jobs before their time", async () => {
    await repo.enqueue({ type: "publish.target", payload: {}, runAt: new Date(now.getTime() + 60_000), idempotencyKey: "later" });
    expect(await runner("w", async () => ({ kind: "done" })).tick()).toBe(false);
    now = new Date(now.getTime() + 61_000);
    expect(await runner("w", async () => ({ kind: "done" })).tick()).toBe(true);
  });

  it("recovers a job whose worker died (stale lock) and runs it once", async () => {
    await repo.enqueue({ type: "publish.target", payload: {}, runAt: now, idempotencyKey: "stale" });
    const claimed = await repo.claimNext("dead-worker", now, 60_000);
    expect(claimed?.lockedBy).toBe("dead-worker");
    // Another worker cannot take it while the lease is valid…
    expect(await repo.claimNext("w2", now, 60_000)).toBeNull();
    // …but can after the lease expires (no heartbeat).
    now = new Date(now.getTime() + 61_000);
    let runs = 0;
    expect(await runner("w2", async () => (runs++, { kind: "done" })).tick()).toBe(true);
    expect(runs).toBe(1);
    // The dead worker coming back cannot complete or overwrite the job.
    await repo.complete(claimed!.id, "dead-worker", now);
    const job = await repo.findById(claimed!.id);
    expect(job?.status).toBe("SUCCEEDED");
    expect(job?.attempts).toBe(2);
  });

  it("retries temporary errors with backoff, then moves the job to dead letters", async () => {
    await repo.enqueue({ type: "publish.target", payload: {}, runAt: now, idempotencyKey: "flaky", maxAttempts: 3 });
    const r = runner("w", async () => {
      throw new RetryableJobError("Meta had a temporary problem", "META_2");
    });
    expect(await r.tick()).toBe(true);
    let job = (await repo.list({}, {})).items[0]!;
    expect(job).toMatchObject({ status: "QUEUED", attempts: 1 });
    expect(job.runAt.getTime() - now.getTime()).toBe(30_000);

    now = new Date(job.runAt.getTime());
    await r.tick();
    job = (await repo.findById(job.id))!;
    expect(job.runAt.getTime() - now.getTime()).toBe(60_000);

    now = new Date(job.runAt.getTime());
    await r.tick();
    job = (await repo.findById(job.id))!;
    expect(job.status).toBe("DEAD");
    expect(job.lastError?.code).toBe("META_2");
  });

  it("does not retry permanent errors", async () => {
    await repo.enqueue({ type: "publish.target", payload: {}, runAt: now, idempotencyKey: "perm" });
    await runner("w", async () => ({ kind: "fail", error: { message: "Permission missing", code: "META_10" } })).tick();
    expect((await JobModel.findOne())?.status).toBe("FAILED");
  });

  it("defers without using up an attempt", async () => {
    await repo.enqueue({ type: "publish.target", payload: {}, runAt: now, idempotencyKey: "defer", maxAttempts: 1 });
    await runner("w", async () => ({ kind: "defer", runAt: new Date(now.getTime() + 300_000), reason: "rate limit" })).tick();
    const job = (await JobModel.findOne())!;
    expect(job.status).toBe("QUEUED");
    expect(job.attempts).toBe(0);
  });

  it("pauses and resumes a broken connection's jobs", async () => {
    const connectionId = newId();
    await repo.enqueue({ type: "publish.target", payload: {}, runAt: now, idempotencyKey: "p1", connectionId });
    await repo.enqueue({ type: "publish.target", payload: {}, runAt: now, idempotencyKey: "p2", connectionId: newId() });
    expect(await repo.pauseForConnection(connectionId)).toBe(1);
    let runs = 0;
    const r = runner("w", async () => (runs++, { kind: "done" }));
    await r.tick();
    await r.tick();
    expect(runs).toBe(1);
    expect(await repo.resumeForConnection(connectionId, now)).toBe(1);
    await r.tick();
    expect(runs).toBe(2);
  });

  it("graceful stop gives unfinished jobs back without counting the attempt", async () => {
    await repo.enqueue({ type: "publish.target", payload: {}, runAt: now, idempotencyKey: "slow" });
    let release!: () => void;
    const r = new JobRunner(repo, { "publish.target": () => new Promise((res) => (release = () => res({ kind: "done" }))) }, { workerId: "w", concurrency: 1, leaseMs: 60_000, pollMs: 5 });
    r.start();
    await new Promise((res) => setTimeout(res, 200));
    await r.stop(50);
    const job = (await JobModel.findOne())!;
    expect(job.status).toBe("QUEUED");
    expect(job.attempts).toBe(0);
    release();
  });
});
