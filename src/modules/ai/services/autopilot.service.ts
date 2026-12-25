import type { AuditService } from "@/modules/audit/services/audit.service";
import type { Actor } from "@/modules/auth/domain/actor";
import type { SocialAccountRepository } from "@/modules/connections/repositories/social-account.repository";
import { formatPlatform } from "@/modules/media/domain/media-rules";
import type { NotificationService } from "@/modules/notifications/services/notification.service";
import type { PostRepository } from "@/modules/posts/repositories/post.repository";
import type { PostService } from "@/modules/posts/services/post.service";
import type { WorkspaceOwnerIdRepository, WorkspaceRepository } from "@/modules/users/repositories/workspace.repository";
import type { Clock } from "@/shared/clock";
import { NotFoundError, ValidationError, isDomainError } from "@/shared/errors";
import { logger } from "@/shared/logger";
import { localToUtc, utcToLocalInput } from "@/shared/time";
import { parseInput } from "@/shared/validation/zod";
import { defaultAutopilot, nextSlot, type AutopilotConfig } from "../domain/autopilot";
import type { AutopilotRepository, AutopilotSchedulerRepository } from "../repositories/autopilot.repository";
import { autopilotSchema } from "../schemas/autopilot.schemas";
import type { AiService } from "./ai.service";

export interface AutopilotDeps {
  repo: AutopilotRepository & AutopilotSchedulerRepository;
  accounts: SocialAccountRepository;
  workspaces: WorkspaceRepository;
  owners: WorkspaceOwnerIdRepository;
  ai: AiService;
  posts: PostService;
  postRepo: PostRepository;
  notifications: NotificationService;
  audit: AuditService;
  clock: Clock;
  flags?: { assertEnabled(flag: "publishing" | "aiStudio" | "autopilot" | "automations"): Promise<void>; isEnabled(flag: "publishing" | "aiStudio" | "autopilot" | "automations"): Promise<boolean> };
}

/** Posts are generated this far ahead of their slot, so there is time to approve them. */
const LEAD_MS = 3 * 3600_000;

export class AutopilotService {
  constructor(private readonly d: AutopilotDeps) {}

  async get(actor: Actor): Promise<AutopilotConfig> {
    return (await this.d.repo.get(actor.workspaceId)) ?? defaultAutopilot(actor.workspaceId);
  }

  async save(actor: Actor, input: unknown): Promise<AutopilotConfig> {
    const data = parseInput(autopilotSchema, input);
    const accounts = await this.d.accounts.listForWorkspace(actor.workspaceId);
    for (const t of data.targets) {
      const acc = accounts.find((a) => a.id === t.socialAccountId);
      if (!acc) throw new ValidationError("One of the accounts is not connected.", { targets: ["One of the accounts is not connected."] });
      if (formatPlatform(t.format) !== acc.platform) throw new ValidationError("A format does not match its account.", { targets: ["A format does not match its account."] });
    }
    const ws = await this.d.workspaces.findForOwner(actor.workspaceId, actor.userId);
    if (!ws) throw new NotFoundError();
    const next = data.enabled ? nextSlot(new Date(this.d.clock.now().getTime() + LEAD_MS), ws.timezone, data.days, data.times) : null;
    const saved = await this.d.repo.upsert(actor.workspaceId, {
      enabled: data.enabled,
      topics: data.topics,
      days: [...new Set(data.days)].sort(),
      times: [...new Set(data.times)].sort(),
      targets: data.targets,
      mode: data.mode,
      dailyCap: data.dailyCap,
      language: data.language,
      nextSlotAt: next,
      lastError: null,
    });
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "autopilot.saved", ip: actor.ip, metadata: { enabled: data.enabled, mode: data.mode, dailyCap: data.dailyCap } });
    return saved;
  }

  async setPaused(actor: Actor, paused: boolean): Promise<AutopilotConfig> {
    const current = await this.get(actor);
    const saved = await this.d.repo.upsert(actor.workspaceId, { paused: !!paused, enabled: current.enabled });
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: paused ? "autopilot.paused" : "autopilot.resumed", ip: actor.ip });
    return saved;
  }

  /** Worker: handles every workspace whose next slot is due soon. */
  async runDue(limit = 20): Promise<number> {
    if (this.d.flags && !(await this.d.flags.isEnabled("autopilot"))) return 0;
    let handled = 0;
    for (let i = 0; i < limit; i++) {
      const now = this.d.clock.now();
      const cfg = await this.d.repo.claimDue(new Date(now.getTime() + LEAD_MS), new Date(now.getTime() + 10 * 60_000));
      if (!cfg) break;
      await this.runOne(cfg);
      handled += 1;
    }
    return handled;
  }

  private async runOne(cfg: AutopilotConfig): Promise<void> {
    const slot = cfg.nextSlotAt!;
    const ownerId = await this.d.owners.findOwnerId(cfg.workspaceId);
    const ws = ownerId ? await this.d.workspaces.findForOwner(cfg.workspaceId, ownerId) : null;
    if (!ownerId || !ws) {
      await this.d.repo.release(cfg.workspaceId, { enabled: false, lastError: "Workspace not found." });
      return;
    }
    // The worker acts as the workspace owner; every service still checks the workspace.
    const actor: Actor = { userId: ownerId, role: "USER", sessionId: "autopilot", workspaceId: cfg.workspaceId, ip: "worker", requestId: `autopilot-${slot.getTime()}` };
    const following = nextSlot(slot, ws.timezone, cfg.days, cfg.times);
    const topic = cfg.topics[cfg.topicCursor % Math.max(1, cfg.topics.length)] ?? "";
    try {
      const platforms = [...new Set(cfg.targets.map((t) => formatPlatform(t.format)))];
      const generated = await this.d.ai.generate(actor, { topic, platforms, format: cfg.targets[0]!.format, variants: 1, language: cfg.language }, { model: "bulk", type: "AUTOPILOT" });
      const v = generated.variants[0]!;

      let mediaIds: string[] = [];
      let imageProblem: string | null = null;
      if (cfg.targets.some((t) => t.format.startsWith("IG_"))) {
        try {
          mediaIds = [(await this.d.ai.generateImage(actor, { prompt: v.imagePrompt, addLogo: !!ws.brandProfile?.logoMediaId, shape: "square" })).id];
        } catch (err) {
          imageProblem = isDomainError(err) ? err.publicMessage : "The image could not be created.";
        }
      }

      const draft = await this.d.posts.saveDraft(
        actor,
        {
          content: v.facebookCaption,
          mediaIds,
          altText: v.altText,
          targets: cfg.targets.map((t) => ({ socialAccountId: t.socialAccountId, format: t.format, captionOverride: t.format.startsWith("IG_") ? v.instagramCaption : null })),
          scheduledLocal: utcToLocalInput(slot, ws.timezone),
        },
        "AUTOPILOT",
      );

      let reason: string | null = imageProblem;
      if (!reason && generated.warnings.length) reason = generated.warnings[0]!;
      const banned = this.d.ai.containsBannedWord(`${v.instagramCaption}\n${v.facebookCaption}`, ws.brandProfile ?? {});
      if (banned) reason = `It contains the banned word "${banned}".`;

      if (cfg.mode === "AUTO_PUBLISH" && !reason) {
        const dayKey = utcToLocalInput(slot, ws.timezone).slice(0, 10);
        const from = localToUtc(`${dayKey}T00:00`, ws.timezone)!;
        const to = new Date(from.getTime() + 24 * 3600_000);
        const already = await this.d.postRepo.countScheduledBySource(cfg.workspaceId, "AUTOPILOT", from, to);
        if (already >= cfg.dailyCap) reason = `The daily limit of ${cfg.dailyCap} automatic post(s) is reached.`;
        else {
          try {
            await this.d.posts.schedule(actor, { postId: draft.id, scheduledLocal: utcToLocalInput(slot, ws.timezone) });
          } catch (err) {
            reason = isDomainError(err) ? err.publicMessage : "It did not pass validation.";
          }
        }
      }

      if (cfg.mode === "REQUIRE_APPROVAL" || reason) {
        await this.d.posts.submitForApproval(actor, draft.id);
        await this.d.notifications.notify({
          workspaceId: cfg.workspaceId,
          type: "SYSTEM",
          title: "Autopilot post waiting for approval",
          body: reason ? `Autopilot drafted a post for ${utcToLocalInput(slot, ws.timezone).replace("T", " ")} but did not schedule it: ${reason}` : `Autopilot drafted a post for ${utcToLocalInput(slot, ws.timezone).replace("T", " ")}. Approve it to schedule.`,
          link: `/app/posts/${draft.id}`,
        });
      }
      await this.d.repo.release(cfg.workspaceId, { nextSlotAt: following, topicCursor: cfg.topicCursor + 1, lastRunAt: this.d.clock.now(), lastError: null });
    } catch (err) {
      const message = isDomainError(err) ? err.publicMessage : "Autopilot could not create a post.";
      logger.warn({ err, workspaceId: cfg.workspaceId }, "Autopilot slot failed");
      await this.d.repo.release(cfg.workspaceId, { nextSlotAt: following, lastRunAt: this.d.clock.now(), lastError: message });
      await this.d.notifications.notify({ workspaceId: cfg.workspaceId, type: "SYSTEM", title: "Autopilot skipped a post", body: message, link: "/app/studio/autopilot" });
    }
  }
}
