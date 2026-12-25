import "./service-name";
import os from "node:os";
import { randomUUID } from "node:crypto";
import { buildServices } from "@/server/composition";
import { JobRunner } from "@/modules/jobs/services/job-runner";
import { connectDb, disconnectDb } from "@/shared/db/connection";
import { getEnv } from "@/shared/env";
import { logger } from "@/shared/logger";
import { buildHandlers } from "./handlers";

/**
 * Long-running worker: `npm run worker`. Several can run at once; each claims
 * jobs atomically with a lease. Periodic tasks are enqueued as jobs with a
 * per-period idempotency key, so exactly one worker runs each of them.
 */
async function main() {
  const env = getEnv();
  if (process.env.E2E_MOCKS === "1" && process.env.NODE_ENV !== "production") {
    const { startExternalMocks } = await import("../../e2e/mocks");
    startExternalMocks();
  }
  await connectDb();
  const built = buildServices();
  const workerId = env.WORKER_ID ?? `${os.hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;

  const runner = new JobRunner(built.repos.jobs, buildHandlers(built.services), {
    workerId,
    concurrency: Number(process.env.WORKER_CONCURRENCY ?? 2),
    leaseMs: 120_000,
    pollMs: 2_000,
  });

  const schedulePeriodic = async () => {
    const hour = new Date().toISOString().slice(0, 13);
    await built.services.jobs.enqueue({ type: "health.check", payload: {}, runAt: new Date(), idempotencyKey: `health:${hour}`, maxAttempts: 1 }).catch((err: unknown) => logger.error({ err }, "Could not schedule health check"));
  };
  const scheduleAutopilot = async () => {
    const bucket = Math.floor(Date.now() / (10 * 60_000));
    await built.services.jobs.enqueue({ type: "autopilot.generate", payload: {}, runAt: new Date(), idempotencyKey: `autopilot:${bucket}`, maxAttempts: 1 }).catch((err: unknown) => logger.error({ err }, "Could not schedule autopilot"));
  };
  await schedulePeriodic();
  await scheduleAutopilot();
  const timer = setInterval(() => {
    void schedulePeriodic();
    void scheduleAutopilot();
  }, 5 * 60_000);

  runner.start();
  logger.info({ workerId }, "Worker started");

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, "Worker stopping: finishing running jobs");
    clearInterval(timer);
    await runner.stop(25_000);
    await disconnectDb();
    logger.info("Worker stopped");
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err: unknown) => {
  logger.fatal({ err }, "Worker crashed");
  process.exit(1);
});
