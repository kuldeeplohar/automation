import type { AuditService } from "@/modules/audit/services/audit.service";
import type { Actor } from "@/modules/auth/domain/actor";
import type { SocialAccount } from "@/modules/connections/domain/connection";
import { FEATURE_DEFINITIONS } from "@/modules/connections/domain/features";
import type { SocialAccountRepository } from "@/modules/connections/repositories/social-account.repository";
import type { JobService } from "@/modules/jobs/services/job.service";
import { toMediaMeta } from "@/modules/media/domain/media-asset";
import { formatPlatform, hasErrors, validateTarget, type RuleIssue } from "@/modules/media/domain/media-rules";
import type { MediaAssetRepository } from "@/modules/media/repositories/media-asset.repository";
import type { UsageService, Reservation } from "@/modules/plans/services/usage.service";
import type { WorkspaceRepository } from "@/modules/users/repositories/workspace.repository";
import type { Clock } from "@/shared/clock";
import type { UnitOfWork } from "@/shared/db/unit-of-work";
import { ConflictError, NotFoundError, ValidationError } from "@/shared/errors";
import type { Page, PageRequest } from "@/shared/pagination";
import { localToUtc } from "@/shared/time";
import { parseInput } from "@/shared/validation/zod";
import { captionFor, EDITABLE_STATUSES, FORMAT_FEATURE, rollUpStatus, type Post, type PostSource, type PostStatus, type PostTarget } from "../domain/post";
import type { PostRepository, PostTargetRepository } from "../repositories/post.repository";
import { postIdSchema, rangeSchema, resolveReviewSchema, saveDraftSchema, scheduleSchema } from "../schemas/post.schemas";
import type { PublishJobPayload } from "./publish.service";

export interface PostServiceDeps {
  posts: PostRepository;
  targets: PostTargetRepository;
  accounts: SocialAccountRepository;
  assets: MediaAssetRepository;
  workspaces: WorkspaceRepository;
  usage: UsageService;
  jobs: JobService;
  uow: UnitOfWork;
  audit: AuditService;
  clock: Clock;
  flags?: { assertEnabled(flag: "publishing" | "aiStudio" | "autopilot" | "automations"): Promise<void>; isEnabled(flag: "publishing" | "aiStudio" | "autopilot" | "automations"): Promise<boolean> };
}

export interface TargetValidation {
  targetId: string;
  socialAccountId: string;
  accountName: string;
  issues: RuleIssue[];
}

export interface PostValidation {
  ok: boolean;
  post: RuleIssue[];
  targets: TargetValidation[];
}

export interface PostWithTargets extends Post {
  targets: PostTarget[];
}

/** Earliest allowed schedule time: one minute from now (past times are rejected). */
const MIN_LEAD_MS = 60_000;
const MAX_AHEAD_MS = 365 * 24 * 3600_000;

export class PostService {
  constructor(private readonly d: PostServiceDeps) {}

  /** Create or update a draft (autosave). Only drafts and posts awaiting approval are editable. */
  async saveDraft(actor: Actor, input: unknown, source: PostSource = "MANUAL"): Promise<PostWithTargets> {
    const data = parseInput(saveDraftSchema, input);
    const workspace = await this.workspace(actor);
    const accounts = await this.d.accounts.listForWorkspace(actor.workspaceId);
    const targets = data.targets.map((t) => {
      const account = accounts.find((a) => a.id === t.socialAccountId);
      if (!account) throw new ValidationError("One of the selected accounts is not connected.", { targets: ["One of the selected accounts is not connected."] });
      if (formatPlatform(t.format) !== account.platform) throw new ValidationError("That format does not match the account type.", { targets: ["That format does not match the account type."] });
      return { socialAccountId: t.socialAccountId, platform: account.platform, format: t.format, captionOverride: t.captionOverride ?? null };
    });
    const media = await this.d.assets.findManyByIds(actor.workspaceId, data.mediaIds);
    if (media.length !== data.mediaIds.length) throw new ValidationError("Some media files were not found.", { mediaIds: ["Some media files were not found."] });

    const scheduledAt = data.scheduledLocal ? localToUtc(data.scheduledLocal, workspace.timezone) : null;
    const fields = {
      content: data.content,
      link: data.link?.trim() || null,
      mediaIds: data.mediaIds,
      altText: data.altText?.trim() || null,
      scheduledAt,
      timezone: workspace.timezone,
    };

    const postId = await this.d.uow.run(async (tx) => {
      let post: Post | null;
      if (data.postId) {
        post = await this.d.posts.findById(actor.workspaceId, data.postId, { tx });
        if (!post) throw new NotFoundError("Post not found.");
        if (!EDITABLE_STATUSES.includes(post.status)) throw new ConflictError("This post is scheduled or published. Unschedule it to edit.");
        await this.d.posts.update(actor.workspaceId, post.id, fields, { tx });
      } else {
        post = await this.d.posts.create(actor.workspaceId, actor.userId, source, fields, { tx });
      }
      await this.d.targets.replaceForPost(actor.workspaceId, post.id, targets, { tx });
      return post.id;
    });
    return this.get(actor, postId);
  }

  async get(actor: Actor, rawPostId: unknown): Promise<PostWithTargets> {
    const postId = parseInput(postIdSchema, rawPostId);
    const post = await this.d.posts.findById(actor.workspaceId, postId);
    if (!post) throw new NotFoundError("Post not found.");
    return { ...post, targets: await this.d.targets.listForPost(actor.workspaceId, post.id) };
  }

  /** Validates every target separately with the shared rules, capabilities and the schedule time. */
  async validate(actor: Actor, rawPostId: unknown, scheduledAt?: Date | null): Promise<PostValidation> {
    const post = await this.get(actor, rawPostId);
    return this.validatePost(actor.workspaceId, post, scheduledAt === undefined ? post.scheduledAt : scheduledAt);
  }

  private async validatePost(workspaceId: string, post: PostWithTargets, scheduledAt: Date | null): Promise<PostValidation> {
    const postIssues: RuleIssue[] = [];
    if (!post.targets.length) postIssues.push({ code: "NO_TARGETS", field: "targets", message: "Choose at least one account to post to.", severity: "error" });
    if (scheduledAt) {
      const now = this.d.clock.now().getTime();
      if (scheduledAt.getTime() < now + MIN_LEAD_MS) postIssues.push({ code: "SCHEDULE_IN_PAST", field: "scheduledAt", message: "Choose a time in the future.", severity: "error" });
      if (scheduledAt.getTime() > now + MAX_AHEAD_MS) postIssues.push({ code: "SCHEDULE_TOO_FAR", field: "scheduledAt", message: "Posts can be scheduled up to one year ahead.", severity: "error" });
    }
    const media = await this.d.assets.findManyByIds(workspaceId, post.mediaIds);
    if (media.some((m) => m.status !== "READY") || media.length !== post.mediaIds.length) {
      postIssues.push({ code: "MEDIA_NOT_READY", field: "media", message: "Some media files are missing or still processing.", severity: "error" });
    }
    const accounts = await this.d.accounts.listForWorkspace(workspaceId);
    const targets = post.targets.map((t): TargetValidation => {
      const account: SocialAccount | undefined = accounts.find((a) => a.id === t.socialAccountId);
      const issues: RuleIssue[] = [];
      if (!account) issues.push({ code: "ACCOUNT_REMOVED", field: "account", message: "This account is no longer connected.", severity: "error" });
      else {
        const feature = FORMAT_FEATURE[t.format];
        const cap = account.capabilities[feature];
        if (account.status !== "ACTIVE") issues.push({ code: "ACCOUNT_NEEDS_RECONNECT", field: "account", message: "Reconnect Meta before posting to this account.", severity: "error" });
        else if (cap?.state !== "AVAILABLE") issues.push({ code: "FEATURE_LOCKED", field: "account", message: `${FEATURE_DEFINITIONS[feature].label} is locked: ${cap?.reason ?? "turn it on in Connections."}`, severity: "error" });
      }
      issues.push(...validateTarget({ format: t.format, caption: captionFor(post, t), altText: post.altText, link: post.link, media: media.map(toMediaMeta) }));
      return { targetId: t.id, socialAccountId: t.socialAccountId, accountName: account ? (account.username ? `@${account.username}` : account.name) : "Removed account", issues };
    });
    return { ok: !hasErrors(postIssues) && targets.every((t) => !hasErrors(t.issues)), post: postIssues, targets };
  }

  async schedule(actor: Actor, input: unknown): Promise<PostWithTargets> {
    const data = parseInput(scheduleSchema, input);
    const workspace = await this.workspace(actor);
    const at = localToUtc(data.scheduledLocal, workspace.timezone);
    if (!at) throw new ValidationError("That date and time does not exist in your time zone.", { scheduledAt: ["That date and time does not exist."] });
    return this.queue(actor, data.postId, at);
  }

  async publishNow(actor: Actor, rawPostId: unknown): Promise<PostWithTargets> {
    return this.queue(actor, parseInput(postIdSchema, rawPostId), null);
  }

  /** Moves an approved post to SCHEDULED and creates one publish job per target. */
  private async queue(actor: Actor, postId: string, at: Date | null): Promise<PostWithTargets> {
    await this.d.flags?.assertEnabled("publishing");
    const post = await this.get(actor, postId);
    if (!EDITABLE_STATUSES.includes(post.status)) throw new ConflictError("This post is already scheduled or published.");
    const validation = await this.validatePost(actor.workspaceId, post, at);
    if (!validation.ok) {
      const fieldErrors: Record<string, string[]> = {};
      for (const i of validation.post.filter((x) => x.severity === "error")) (fieldErrors[i.field] ??= []).push(i.message);
      for (const t of validation.targets) for (const i of t.issues.filter((x) => x.severity === "error")) (fieldErrors[`targets.${t.targetId}.${i.field}`] ??= []).push(i.message);
      throw new ValidationError("Fix the problems shown next to each account before scheduling.", fieldErrors);
    }

    const workspace = await this.workspace(actor);
    // Reserve the monthly post quota first; give it back if anything below fails.
    const reservation = await this.d.usage.reserve(workspace, "posts", 1);
    const runAt = at ?? this.d.clock.now();
    try {
      const scheduled = await this.d.uow.run(async (tx) => {
        const moved = await this.d.posts.transition(
          actor.workspaceId,
          post.id,
          EDITABLE_STATUSES,
          "SCHEDULED",
          { scheduledAt: runAt, usagePeriod: reservation.period, approvedBy: actor.userId, approvedAt: this.d.clock.now(), bumpVersion: true },
          { tx },
        );
        if (!moved) throw new ConflictError("This post changed in the meantime. Reload and try again.");
        await this.d.targets.setStatusForPost(actor.workspaceId, post.id, ["DRAFT", "FAILED", "CANCELLED"], "SCHEDULED", runAt, { tx });
        return moved;
      });
      await this.enqueueTargets(actor.workspaceId, scheduled, runAt);
    } catch (err) {
      await this.d.usage.release(reservation);
      throw err;
    }
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: at ? "post.scheduled" : "post.publish_now", target: { type: "post", id: post.id }, ip: actor.ip, metadata: { targets: post.targets.length } });
    return this.get(actor, post.id);
  }

  private async enqueueTargets(workspaceId: string, post: Post, runAt: Date): Promise<void> {
    const targets = await this.d.targets.listForPost(workspaceId, post.id);
    const accounts = await this.d.accounts.listForWorkspace(workspaceId);
    for (const t of targets.filter((x) => x.status === "SCHEDULED")) {
      const payload: PublishJobPayload = { workspaceId, postId: post.id, targetId: t.id, version: post.version };
      await this.d.jobs.enqueue({
        type: "publish.target",
        payload: { ...payload },
        runAt,
        idempotencyKey: `publish:${t.id}:v${post.version}`,
        workspaceId,
        postId: post.id,
        connectionId: accounts.find((a) => a.id === t.socialAccountId)?.connectionId ?? null,
      });
    }
  }

  /** Back to draft (to edit): cancels queued jobs and returns the quota. */
  async unschedule(actor: Actor, rawPostId: unknown): Promise<PostWithTargets> {
    const postId = parseInput(postIdSchema, rawPostId);
    const before = await this.get(actor, postId);
    const moved = await this.d.uow.run(async (tx) => {
      const p = await this.d.posts.transition(actor.workspaceId, postId, ["SCHEDULED"], "DRAFT", { bumpVersion: true, usagePeriod: null }, { tx });
      if (!p) throw new ConflictError("Only scheduled posts that have not started publishing can be unscheduled.");
      await this.d.targets.setStatusForPost(actor.workspaceId, postId, ["SCHEDULED"], "DRAFT", undefined, { tx });
      return p;
    });
    await this.d.jobs.cancelForPost(actor.workspaceId, postId);
    await this.releaseQuota(actor.workspaceId, before);
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "post.unscheduled", target: { type: "post", id: moved.id }, ip: actor.ip });
    return this.get(actor, postId);
  }

  async cancel(actor: Actor, rawPostId: unknown): Promise<PostWithTargets> {
    const postId = parseInput(postIdSchema, rawPostId);
    const before = await this.get(actor, postId);
    const moved = await this.d.uow.run(async (tx) => {
      const p = await this.d.posts.transition(actor.workspaceId, postId, ["DRAFT", "PENDING_APPROVAL", "SCHEDULED"], "CANCELLED", { bumpVersion: true }, { tx });
      if (!p) throw new ConflictError("This post is already publishing or finished.");
      await this.d.targets.setStatusForPost(actor.workspaceId, postId, ["DRAFT", "SCHEDULED"], "CANCELLED", undefined, { tx });
      return p;
    });
    await this.d.jobs.cancelForPost(actor.workspaceId, postId);
    if (before.status === "SCHEDULED") await this.releaseQuota(actor.workspaceId, before);
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "post.cancelled", target: { type: "post", id: moved.id }, ip: actor.ip });
    return this.get(actor, postId);
  }

  /** Submit an AI/autopilot post for approval (Phase 4 uses this). */
  async submitForApproval(actor: Actor, rawPostId: unknown): Promise<PostWithTargets> {
    const postId = parseInput(postIdSchema, rawPostId);
    const p = await this.d.posts.transition(actor.workspaceId, postId, ["DRAFT"], "PENDING_APPROVAL");
    if (!p) throw new ConflictError("Only drafts can be sent for approval.");
    return this.get(actor, postId);
  }

  /** Retry one failed target: a fresh job, the other targets stay as they are. */
  async retryTarget(actor: Actor, rawTargetId: unknown): Promise<PostWithTargets> {
    const targetId = parseInput(postIdSchema, rawTargetId);
    const target = await this.d.targets.findById(actor.workspaceId, targetId);
    if (!target) throw new NotFoundError();
    if (target.status !== "FAILED") throw new ConflictError("Only failed targets can be retried.");
    const post = await this.get(actor, target.postId);
    const validation = await this.validatePost(actor.workspaceId, { ...post, targets: [target] }, null);
    if (!validation.ok) throw new ValidationError("Fix the problems with this account before retrying.");
    await this.d.targets.patch(actor.workspaceId, target.id, { status: "SCHEDULED", lastError: null });
    await this.d.posts.setStatus(actor.workspaceId, post.id, "PUBLISHING");
    const accounts = await this.d.accounts.listForWorkspace(actor.workspaceId);
    await this.d.jobs.enqueue({
      type: "publish.target",
      payload: { workspaceId: actor.workspaceId, postId: post.id, targetId: target.id, version: post.version },
      runAt: this.d.clock.now(),
      idempotencyKey: `publish:${target.id}:v${post.version}:retry:${this.d.clock.now().getTime()}`,
      workspaceId: actor.workspaceId,
      postId: post.id,
      connectionId: accounts.find((a) => a.id === target.socialAccountId)?.connectionId ?? null,
    });
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "post.target_retried", target: { type: "postTarget", id: target.id }, ip: actor.ip });
    return this.get(actor, post.id);
  }

  /**
   * A target whose result was uncertain: the person checked the account and
   * says it is live (MARK_PUBLISHED) or not (RETRY, an explicit choice).
   */
  async resolveReview(actor: Actor, input: unknown): Promise<PostWithTargets> {
    const data = parseInput(resolveReviewSchema, input);
    const target = await this.d.targets.findById(actor.workspaceId, data.targetId);
    if (!target || target.status !== "NEEDS_REVIEW") throw new NotFoundError("Nothing to review here.");
    if (data.resolution === "MARK_PUBLISHED") {
      await this.d.targets.patch(actor.workspaceId, target.id, { status: "PUBLISHED", permalink: data.permalink ?? null, publishedAt: this.d.clock.now(), lastError: null });
      const all = await this.d.targets.listForPost(actor.workspaceId, target.postId);
      await this.d.posts.setStatus(actor.workspaceId, target.postId, rollUpStatus(all));
    } else {
      await this.d.targets.patch(actor.workspaceId, target.id, { status: "FAILED" });
      await this.retryTarget(actor, target.id);
    }
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "post.review_resolved", target: { type: "postTarget", id: target.id }, ip: actor.ip, metadata: { resolution: data.resolution } });
    return this.get(actor, target.postId);
  }

  async duplicate(actor: Actor, rawPostId: unknown): Promise<PostWithTargets> {
    const post = await this.get(actor, rawPostId);
    return this.saveDraft(actor, {
      content: post.content,
      link: post.link,
      mediaIds: post.mediaIds,
      altText: post.altText,
      targets: post.targets.map((t) => ({ socialAccountId: t.socialAccountId, format: t.format, captionOverride: t.captionOverride })),
    });
  }

  async delete(actor: Actor, rawPostId: unknown): Promise<void> {
    const post = await this.get(actor, rawPostId);
    if (!["DRAFT", "CANCELLED", "FAILED", "PENDING_APPROVAL"].includes(post.status)) throw new ConflictError("Scheduled or published posts cannot be deleted. Cancel it first.");
    await this.d.uow.run((tx) => this.d.posts.delete(actor.workspaceId, post.id, { tx }));
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "post.deleted", target: { type: "post", id: post.id }, ip: actor.ip });
  }

  async calendar(actor: Actor, input: unknown): Promise<PostWithTargets[]> {
    const { from, to } = parseInput(rangeSchema, input);
    const posts = await this.d.posts.listRange(actor.workspaceId, from, to);
    const targets = await this.d.targets.listForPosts(actor.workspaceId, posts.map((p) => p.id));
    return posts.map((p) => ({ ...p, targets: targets.filter((t) => t.postId === p.id) }));
  }

  async list(actor: Actor, filter: { status?: PostStatus[] }, page: PageRequest): Promise<Page<PostWithTargets>> {
    const res = await this.d.posts.list(actor.workspaceId, filter, page);
    const targets = await this.d.targets.listForPosts(actor.workspaceId, res.items.map((p) => p.id));
    return { items: res.items.map((p) => ({ ...p, targets: targets.filter((t) => t.postId === p.id) })), nextCursor: res.nextCursor };
  }

  private async releaseQuota(workspaceId: string, post: Post): Promise<void> {
    if (!post.usagePeriod) return;
    const reservation: Reservation = { workspaceId, metric: "posts", period: post.usagePeriod, amount: 1 };
    await this.d.usage.release(reservation);
  }

  private async workspace(actor: Actor) {
    const ws = await this.d.workspaces.findForOwner(actor.workspaceId, actor.userId);
    if (!ws) throw new NotFoundError();
    return ws;
  }
}
