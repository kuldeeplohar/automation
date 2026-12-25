import { z } from "zod";
import { assertAdmin, type Actor } from "@/modules/auth/domain/actor";
import type { AdminAuditLogRepository } from "@/modules/audit/repositories/audit-log.repository";
import type { AuditService } from "@/modules/audit/services/audit.service";
import type { SessionRepository } from "@/modules/auth/repositories/session.repository";
import type { AdminConnectionRepository } from "@/modules/connections/repositories/meta-connection.repository";
import type { JobQueueRepository } from "@/modules/jobs/repositories/job.repository";
import type { PlanRepository } from "@/modules/plans/repositories/plan.repository";
import type { WebhookEventRepository } from "@/modules/webhooks/repositories/webhook-event.repository";
import type { Clock } from "@/shared/clock";
import { ForbiddenError, NotFoundError, ValidationError } from "@/shared/errors";
import type { PageRequest } from "@/shared/pagination";
import { parseInput } from "@/shared/validation/zod";
import type { Role, UserStatus } from "../domain/user";
import type { AdminUserRepository } from "../repositories/admin-user.repository";
import type { AdminWorkspaceRepository } from "../repositories/workspace.repository";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id.");
const limit = z.number().int().min(0).max(1_000_000_000_000).nullable();
const planSchema = z.strictObject({
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,30}$/, "Use lower-case letters, numbers and dashes."),
  name: z.string().trim().min(1).max(60),
  isDefault: z.boolean(),
  active: z.boolean(),
  limits: z.strictObject({ accounts: limit, postsPerMonth: limit, aiTextPerMonth: limit, aiImagesPerMonth: limit, automations: limit, storageBytes: limit }),
});

/**
 * Admin console. Every method checks the ADMIN role and uses admin-named,
 * content-free repositories: no tokens, secrets or private messages.
 */
export class AdminService {
  constructor(
    private readonly d: {
      users: AdminUserRepository;
      workspaces: AdminWorkspaceRepository;
      sessions: SessionRepository;
      plans: PlanRepository;
      connections: AdminConnectionRepository;
      jobs: JobQueueRepository;
      webhooks: WebhookEventRepository;
      auditLogs: AdminAuditLogRepository;
      audit: AuditService;
      clock: Clock;
    },
  ) {}

  async users(actor: Actor, filter: { search?: string; status?: UserStatus; role?: Role }, page: PageRequest) {
    assertAdmin(actor);
    const res = await this.d.users.list(filter, page);
    const plans = await this.d.plans.list();
    const items = await Promise.all(
      res.items.map(async (u) => {
        const ws = await this.d.workspaces.findByOwner(u.id);
        return { ...u, workspaceId: ws?.id ?? null, planId: ws?.planId ?? null, planName: plans.find((p) => p.id === ws?.planId)?.name ?? null };
      }),
    );
    return { items, nextCursor: res.nextCursor };
  }

  async setUserStatus(actor: Actor, userId: string, status: UserStatus): Promise<void> {
    assertAdmin(actor);
    const id = parseInput(objectId, userId);
    if (id === actor.userId) throw new ForbiddenError("You cannot suspend your own account.");
    if (status !== "ACTIVE" && status !== "SUSPENDED") throw new ValidationError("Unknown status.");
    const user = await this.d.users.setStatus(id, status);
    if (!user) throw new NotFoundError("User not found.");
    // Suspension signs the user out everywhere.
    if (status === "SUSPENDED") await this.d.sessions.deleteAllForUser(id);
    await this.d.audit.record({ actorId: actor.userId, action: status === "SUSPENDED" ? "admin.user_suspended" : "admin.user_reactivated", target: { type: "user", id }, ip: actor.ip });
  }

  async changePlan(actor: Actor, userId: string, planId: string): Promise<void> {
    assertAdmin(actor);
    const ws = await this.d.workspaces.findByOwner(parseInput(objectId, userId));
    const plan = await this.d.plans.findById(parseInput(objectId, planId));
    if (!ws || !plan) throw new NotFoundError();
    await this.d.workspaces.setPlan(ws.id, plan.id);
    await this.d.audit.record({ actorId: actor.userId, workspaceId: ws.id, action: "admin.plan_changed", target: { type: "workspace", id: ws.id }, ip: actor.ip, metadata: { plan: plan.slug } });
  }

  async plans(actor: Actor) {
    assertAdmin(actor);
    const [plans, counts] = await Promise.all([this.d.plans.list(), this.d.workspaces.countByPlan()]);
    return plans.map((p) => ({ ...p, workspaces: counts[p.id] ?? 0 }));
  }

  async savePlan(actor: Actor, input: unknown) {
    assertAdmin(actor);
    const data = parseInput(planSchema, input);
    const plan = await this.d.plans.upsertBySlug(data);
    await this.d.audit.record({ actorId: actor.userId, action: "admin.plan_saved", target: { type: "plan", id: plan.id }, ip: actor.ip, metadata: { slug: plan.slug } });
    return plan;
  }

  async connectionHealth(actor: Actor, status?: string) {
    assertAdmin(actor);
    const [list, counts] = await Promise.all([this.d.connections.list({ status }, 200), this.d.connections.countByStatus()]);
    return { list, counts };
  }

  async jobs(actor: Actor, status: "DEAD" | "FAILED" | "QUEUED" | "RUNNING" | "PAUSED", page: PageRequest) {
    assertAdmin(actor);
    const [list, counts] = await Promise.all([this.d.jobs.list({ status: [status] }, page), this.d.jobs.countByStatus()]);
    // Payloads hold ids only; they are shown so support can trace a job.
    return { list, counts };
  }

  async requeueJob(actor: Actor, jobId: string): Promise<void> {
    assertAdmin(actor);
    if (!(await this.d.jobs.requeue(parseInput(objectId, jobId), this.d.clock.now()))) throw new NotFoundError("Only failed or dead jobs can be retried.");
    await this.d.audit.record({ actorId: actor.userId, action: "admin.job_requeued", target: { type: "job", id: jobId }, ip: actor.ip });
  }

  async webhookHealth(actor: Actor) {
    assertAdmin(actor);
    const now = this.d.clock.now().getTime();
    const [day, week] = await Promise.all([this.d.webhooks.health(new Date(now - 24 * 3600_000)), this.d.webhooks.health(new Date(now - 7 * 24 * 3600_000))]);
    return { day, week };
  }

  async audit(actor: Actor, filter: { action?: string; actorId?: string; workspaceId?: string }, page: PageRequest) {
    assertAdmin(actor);
    return this.d.auditLogs.list(filter, page);
  }
}
