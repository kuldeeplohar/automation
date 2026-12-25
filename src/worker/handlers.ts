import { z } from "zod";
import type { JobHandler } from "@/modules/jobs/services/job-runner";
import type { JobType } from "@/modules/jobs/domain/job";
import type { Services } from "@/server/composition";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const publishPayload = z.object({ workspaceId: objectId, postId: objectId, targetId: objectId, version: z.number().int().min(0) });

export function buildHandlers(services: Services["services"]): Partial<Record<JobType, JobHandler>> {
  return {
    "publish.target": async (job) => {
      const payload = publishPayload.safeParse(job.payload);
      if (!payload.success) return { kind: "fail", error: { message: "Invalid job payload", code: "BAD_PAYLOAD" } };
      return services.publish.publishTarget(payload.data, { attempts: job.attempts, maxAttempts: job.maxAttempts });
    },
    "webhook.process": async (job) => {
      const eventId = typeof job.payload.eventId === "string" && /^[a-f\d]{24}$/i.test(job.payload.eventId) ? job.payload.eventId : null;
      if (!eventId) return { kind: "fail", error: { message: "Invalid job payload", code: "BAD_PAYLOAD" } };
      return services.webhookProcess.process(eventId);
    },
    "autopilot.generate": async () => {
      await services.autopilot.runDue();
      return { kind: "done" };
    },
    "health.check": async () => {
      await services.health.runDue();
      return { kind: "done" };
    },
  };
}
