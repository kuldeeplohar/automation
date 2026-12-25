import { MetaApiError, MetaNetworkError } from "@/integrations/meta/errors";
import type { MetaGraphClient } from "@/integrations/meta/graph-client";
import { FacebookPublisher, findMatching, InstagramPublisher, type ContainerStatus } from "@/integrations/meta/publishers";
import type { MetaUsageTracker } from "@/integrations/meta/usage-tracker";
import type { ConnectionCredentialService, AccountCredentials } from "@/modules/connections/services/connection-credentials.service";
import type { CapabilityService } from "@/modules/connections/services/capability.service";
import type { JobOutcome } from "@/modules/jobs/domain/job";
import { toMediaMeta, type MediaAsset } from "@/modules/media/domain/media-asset";
import { hasErrors, MEDIA_RULES, validateTarget } from "@/modules/media/domain/media-rules";
import type { MediaService } from "@/modules/media/services/media.service";
import type { NotificationService } from "@/modules/notifications/services/notification.service";
import type { Clock } from "@/shared/clock";
import { isDomainError } from "@/shared/errors";
import { logger } from "@/shared/logger";
import { captionFor, FORMAT_FEATURE, rollUpStatus, type Post, type PostTarget, type TargetError } from "../domain/post";
import type { PostRepository, PostTargetRepository } from "../repositories/post.repository";

export interface PublishJobPayload {
  workspaceId: string;
  postId: string;
  targetId: string;
  version: number;
}

export interface PublishServiceDeps {
  posts: PostRepository;
  targets: PostTargetRepository;
  capabilities: CapabilityService;
  credentials: ConnectionCredentialService;
  media: MediaService;
  /** Graph client bound to one connection's app secret, reporting usage headers. */
  clientFor: (graphVersion: string, appId: string, appSecret: string) => MetaGraphClient;
  usage: MetaUsageTracker;
  notifications: NotificationService;
  clock: Clock;
  sleep?: (ms: number) => Promise<void>;
  /** Waits between container status checks inside one job run. */
  pollScheduleMs?: number[];
  flags?: { assertEnabled(flag: "publishing" | "aiStudio" | "autopilot" | "automations"): Promise<void>; isEnabled(flag: "publishing" | "aiStudio" | "autopilot" | "automations"): Promise<boolean> };
}

type Done = { externalId: string; permalink: string | null };

/** Raised inside a flow when the outcome of a publish call is unknown and no match was found. */
class UncertainPublishError extends Error {}

/** Media still processing on Meta's side: come back later without using an attempt. */
class NotReadyYet extends Error {
  constructor(readonly retryInMs: number) {
    super("Media is still processing");
  }
}

const sleepReal = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Publishes one target (one account + format) of a post. Called by the
 * worker for each `publish.target` job. Never publishes twice: a target that
 * already has an external id is done, and a timed-out publish call is checked
 * against the account's recent posts before anything is retried.
 */
export class PublishService {
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly poll: number[];

  constructor(private readonly d: PublishServiceDeps) {
    this.sleep = d.sleep ?? sleepReal;
    this.poll = d.pollScheduleMs ?? [3_000, 5_000, 10_000, 15_000, 30_000];
  }

  async publishTarget(payload: PublishJobPayload, attempt: { attempts: number; maxAttempts: number }): Promise<JobOutcome> {
    const { workspaceId, postId, targetId } = payload;
    if (this.d.flags && !(await this.d.flags.isEnabled("publishing"))) {
      return { kind: "defer", runAt: new Date(this.d.clock.now().getTime() + 15 * 60_000), reason: "Publishing is paused by the administrator." };
    }
    const post = await this.d.posts.findById(workspaceId, postId);
    const existing = await this.d.targets.findById(workspaceId, targetId);
    if (!post || !existing || existing.postId !== postId) return { kind: "done" };
    // Stale job from before a reschedule, or nothing left to do.
    if (post.version !== payload.version || post.status === "CANCELLED" || post.status === "DRAFT") return { kind: "done" };
    if (existing.externalPostId || ["PUBLISHED", "CANCELLED", "NEEDS_REVIEW", "FAILED"].includes(existing.status)) return { kind: "done" };

    // Locked features and invalid content fail without retries.
    try {
      await this.d.capabilities.assertAvailable(workspaceId, existing.socialAccountId, FORMAT_FEATURE[existing.format]);
    } catch (err) {
      if (isDomainError(err)) return this.failTarget(post, existing, { code: err.code, message: err.publicMessage, fix: null, traceId: null, retryable: false });
      throw err;
    }
    const assets: MediaAsset[] = [];
    for (const id of post.mediaIds) {
      try {
        assets.push((await this.d.media.publishUrl(workspaceId, id)).asset);
      } catch {
        return this.failTarget(post, existing, { code: "MEDIA_MISSING", message: "A media file of this post was deleted.", fix: "Edit the post and add the media again.", traceId: null, retryable: false });
      }
    }
    const caption = captionFor(post, existing);
    const issues = validateTarget({ format: existing.format, caption, altText: post.altText, link: post.link, media: assets.map(toMediaMeta) });
    if (hasErrors(issues)) {
      const first = issues.find((i) => i.severity === "error")!;
      return this.failTarget(post, existing, { code: first.code, message: first.message, fix: "Edit the post to fix this, then schedule it again.", traceId: null, retryable: false });
    }

    let ac: AccountCredentials;
    try {
      ac = await this.d.credentials.forAccount(workspaceId, existing.socialAccountId);
    } catch (err) {
      if (isDomainError(err) && err.code === "FEATURE_LOCKED") {
        return { kind: "defer", runAt: new Date(this.d.clock.now().getTime() + 30 * 60_000), reason: err.publicMessage };
      }
      if (isDomainError(err)) return this.failTarget(post, existing, { code: err.code, message: err.publicMessage, fix: null, traceId: null, retryable: false });
      throw err;
    }

    const objectIds = [ac.account.externalId, ...(ac.account.linkedPageId ? [ac.account.linkedPageId] : [])];
    const resumeAt = this.d.usage.resumeAt(ac.creds.appId, objectIds);
    if (resumeAt) return { kind: "defer", runAt: resumeAt, reason: "Waiting for Meta's rate limit to recover." };

    const target = await this.d.targets.claimForPublish(workspaceId, targetId, ["SCHEDULED", "PUBLISHING"], this.d.clock.now());
    if (!target) return { kind: "done" };
    if (target.attempts === 1) await this.d.posts.setStatus(workspaceId, postId, "PUBLISHING");

    const client = this.d.clientFor(ac.connection.graphVersion, ac.creds.appId, ac.creds.appSecret);
    try {
      const done = target.platform === "INSTAGRAM" ? await this.instagram(client, ac, post, target, assets, caption) : await this.facebook(client, ac, post, target, assets, caption);
      if ("deferUntil" in done) return { kind: "defer", runAt: done.deferUntil, reason: done.reason };
      await this.d.targets.patch(workspaceId, targetId, { status: "PUBLISHED", externalPostId: done.externalId, permalink: done.permalink, publishedAt: this.d.clock.now(), lastError: null });
      await this.rollUp(post);
      return { kind: "done" };
    } catch (err) {
      return this.handleError(err, post, target, attempt);
    }
  }

  // ---- Instagram -------------------------------------------------------------

  private async instagram(client: MetaGraphClient, ac: AccountCredentials, post: Post, target: PostTarget, assets: MediaAsset[], caption: string): Promise<Done | { deferUntil: Date; reason: string }> {
    const ig = new InstagramPublisher(client, ac.pageToken);
    const igId = ac.account.externalId;
    const now = this.d.clock.now();

    // Quota from the API; the fallback only applies if Meta returns nothing.
    const limit = await ig.publishingLimit(igId);
    const total = limit.total || MEDIA_RULES.instagram.fallbackPostsPer24h;
    if (limit.used >= total) return { deferUntil: new Date(now.getTime() + 60 * 60_000), reason: `This Instagram account reached its limit of ${total} posts in 24 hours.` };

    let containerId = target.containerId;
    if (containerId) {
      const { status } = await ig.containerStatus(containerId);
      if (status === "PUBLISHED") return this.findAfterUncertain(ig.recentMedia(igId), caption, target, (id) => ig.permalink(id));
      if (status === "EXPIRED" || status === "ERROR") containerId = null;
    }

    if (!containerId) {
      // Containers expire after 24 h, so they are created at publish time.
      const url = async (a: MediaAsset) => (await this.d.media.publishUrl(post.workspaceId, a.id)).url;
      switch (target.format) {
        case "IG_IMAGE":
          containerId = await ig.createImage(igId, { imageUrl: await url(assets[0]!), caption, altText: post.altText });
          break;
        case "IG_REEL":
          containerId = await ig.createReel(igId, { videoUrl: await url(assets[0]!), caption });
          break;
        case "IG_STORY":
          containerId = await ig.createStory(igId, { url: await url(assets[0]!), kind: assets[0]!.kind });
          break;
        case "IG_CAROUSEL": {
          const children: string[] = target.childContainerIds.length === assets.length ? [...target.childContainerIds] : [];
          if (!children.length) {
            for (const a of assets) children.push(await ig.createCarouselItem(igId, { url: await url(a), kind: a.kind, altText: a.kind === "image" ? post.altText : null }));
            await this.d.targets.patch(post.workspaceId, target.id, { childContainerIds: children });
          }
          for (const child of children) await this.waitForContainer(ig, child);
          containerId = await ig.createCarousel(igId, children, caption);
          break;
        }
        default:
          throw new Error(`Unsupported Instagram format ${target.format}`);
      }
      await this.d.targets.patch(post.workspaceId, target.id, { containerId });
    }

    try {
      await this.waitForContainer(ig, containerId);
    } catch (err) {
      if (err instanceof NotReadyYet) return { deferUntil: new Date(this.d.clock.now().getTime() + err.retryInMs), reason: "Instagram is still processing the media." };
      throw err;
    }

    let mediaId: string;
    try {
      mediaId = await ig.publish(igId, containerId);
    } catch (err) {
      if (!this.outcomeUnknown(err)) throw err;
      // The call may have succeeded. The container tells us for sure.
      const { status } = await ig.containerStatus(containerId).catch(() => ({ status: "UNKNOWN" as ContainerStatus | "UNKNOWN" }));
      if (status === "FINISHED") throw err; // not published: safe to retry
      return this.findAfterUncertain(ig.recentMedia(igId), caption, target, (id) => ig.permalink(id));
    }
    return { externalId: mediaId, permalink: await ig.permalink(mediaId).catch(() => null) };
  }

  /** Polls status_code with backoff; long-running media defer the job instead of blocking the worker. */
  private async waitForContainer(ig: InstagramPublisher, containerId: string): Promise<void> {
    for (let i = 0; ; i++) {
      const { status, detail } = await ig.containerStatus(containerId);
      if (status === "FINISHED") return;
      if (status === "PUBLISHED") return;
      if (status === "ERROR") throw new MetaApiError({ message: detail ?? "Instagram could not process the media", code: 100, error_user_msg: `Instagram could not process this media${detail ? `: ${detail}` : "."}` }, 400);
      if (status === "EXPIRED") throw new MetaApiError({ message: "Container expired", code: 9, error_subcode: 2207008 }, 400);
      if (i >= this.poll.length) throw new NotReadyYet(60_000);
      await this.sleep(this.poll[i]!);
    }
  }

  // ---- Facebook --------------------------------------------------------------

  private async facebook(client: MetaGraphClient, ac: AccountCredentials, post: Post, target: PostTarget, assets: MediaAsset[], caption: string): Promise<Done | { deferUntil: Date; reason: string }> {
    const fb = new FacebookPublisher(client, ac.pageToken);
    const pageId = ac.account.externalId;
    const url = async (a: MediaAsset) => (await this.d.media.publishUrl(post.workspaceId, a.id)).url;

    if (target.format === "FB_REEL") {
      const r = MEDIA_RULES.facebook.reel;
      const since = new Date(this.d.clock.now().getTime() - 24 * 3600_000);
      const recent = await this.d.targets.countPublishedSince(post.workspaceId, target.socialAccountId, "FB_REEL", since);
      if (recent >= r.maxPer24hPerPage) return { deferUntil: new Date(this.d.clock.now().getTime() + 60 * 60_000), reason: `Facebook allows ${r.maxPer24hPerPage} Reels per Page in 24 hours through the API.` };

      let videoId = target.containerId;
      if (!videoId) {
        videoId = await fb.reelStart(pageId);
        await this.d.targets.patch(post.workspaceId, target.id, { containerId: videoId });
        await fb.reelUpload(videoId, await url(assets[0]!));
      }
      try {
        const { postId } = await fb.reelFinish(pageId, videoId, caption);
        return { externalId: postId ?? videoId, permalink: await fb.permalink(videoId).catch(() => null) };
      } catch (err) {
        if (!this.outcomeUnknown(err)) throw err;
        const status = await fb.videoStatus(videoId).catch(() => null);
        if (status?.publishStatus === "published" || status?.publishStatus === "complete") return { externalId: videoId, permalink: await fb.permalink(videoId).catch(() => null) };
        return this.findAfterUncertain(fb.recentReels(pageId), caption, target, (id) => fb.permalink(id));
      }
    }

    // FB_POST: one write call creates the post; on an unknown outcome check before anything else.
    const images = assets.filter((a) => a.kind === "image");
    const video = assets.find((a) => a.kind === "video");
    try {
      let id: string;
      if (video) id = await fb.video(pageId, { fileUrl: await url(video), description: caption });
      else if (images.length === 1) id = await fb.photo(pageId, { url: await url(images[0]!), caption });
      else if (images.length > 1) {
        const photoIds: string[] = [];
        for (const img of images) photoIds.push(await fb.unpublishedPhoto(pageId, await url(img)));
        id = await fb.multiPhotoPost(pageId, caption, photoIds);
      } else id = await fb.feed(pageId, { message: caption, link: post.link });
      return { externalId: id, permalink: await fb.permalink(id).catch(() => null) };
    } catch (err) {
      if (!this.outcomeUnknown(err)) throw err;
      return this.findAfterUncertain(fb.recentPosts(pageId), caption, target, (pid) => fb.permalink(pid));
    }
  }

  // ---- outcome handling -----------------------------------------------------

  /** A timeout or a 5xx on a write call: Meta may or may not have created the post. */
  private outcomeUnknown(err: unknown): boolean {
    return (err instanceof MetaNetworkError) || (err instanceof MetaApiError && err.httpStatus >= 500);
  }

  private async findAfterUncertain(recent: Promise<Array<{ id: string; text: string | null; createdAt: Date | null; permalink: string | null }>>, caption: string, target: PostTarget, permalinkOf: (id: string) => Promise<string | null>): Promise<Done> {
    let items;
    try {
      items = await recent;
    } catch {
      throw new UncertainPublishError("Could not check whether the post went out.");
    }
    const match = findMatching(items, caption, target.publishAttemptStartedAt ?? this.d.clock.now());
    if (!match) throw new UncertainPublishError("Meta did not confirm the post and it was not found among recent posts.");
    return { externalId: match.id, permalink: match.permalink ?? (await permalinkOf(match.id).catch(() => null)) };
  }

  private async handleError(err: unknown, post: Post, target: PostTarget, attempt: { attempts: number; maxAttempts: number }): Promise<JobOutcome> {
    if (err instanceof UncertainPublishError) {
      await this.d.targets.patch(post.workspaceId, target.id, {
        status: "NEEDS_REVIEW",
        lastError: { code: "NEEDS_REVIEW", message: `${err.message} It may or may not be live.`, fix: "Check the account. Mark it as published, or retry if it is not there.", traceId: null, retryable: false, at: this.d.clock.now() },
      });
      await this.rollUp(post);
      await this.d.notifications.notify(
        { workspaceId: post.workspaceId, type: "PUBLISH_NEEDS_REVIEW", title: "Please check a post", body: "We could not confirm whether a post was published. Open it to review.", link: `/app/posts/${post.id}` },
        { email: true },
      );
      return { kind: "done" };
    }
    if (err instanceof MetaApiError || err instanceof MetaNetworkError) {
      const info = err instanceof MetaApiError ? err.info : { retryable: true, friendly: "Could not reach Meta.", fix: "The panel will retry automatically.", category: "TEMPORARY" as const };
      const traceId = err instanceof MetaApiError ? err.fbtraceId : null;
      const code = err instanceof MetaApiError ? `META_${err.code ?? err.httpStatus}${err.subcode ? `_${err.subcode}` : ""}` : "META_NETWORK";
      const error = { code, message: info.friendly, fix: info.fix, traceId, retryable: info.retryable };
      if (info.retryable && attempt.attempts < attempt.maxAttempts) {
        await this.d.targets.patch(post.workspaceId, target.id, { lastError: { ...error, at: this.d.clock.now() } });
        return { kind: "retry", error: { message: info.friendly, code } };
      }
      return this.failTarget(post, target, error);
    }
    logger.error({ err, targetId: target.id }, "Unexpected publish error");
    if (attempt.attempts < attempt.maxAttempts) return { kind: "retry", error: { message: "Unexpected error", code: "UNEXPECTED" } };
    return this.failTarget(post, target, { code: "UNEXPECTED", message: "Something went wrong while publishing.", fix: "Try again. If it keeps happening, contact support.", traceId: null, retryable: false });
  }

  private async failTarget(post: Post, target: PostTarget, error: Omit<TargetError, "at">): Promise<JobOutcome> {
    await this.d.targets.patch(post.workspaceId, target.id, { status: "FAILED", lastError: { ...error, at: this.d.clock.now() } });
    await this.rollUp(post);
    await this.d.notifications.notify(
      { workspaceId: post.workspaceId, type: "PUBLISH_FAILED", title: "A post could not be published", body: error.message, link: `/app/posts/${post.id}` },
      { email: true },
    );
    return { kind: "fail", error: { message: error.message, code: error.code } };
  }

  private async rollUp(post: Post): Promise<void> {
    const targets = await this.d.targets.listForPost(post.workspaceId, post.id);
    const status = rollUpStatus(targets);
    await this.d.posts.setStatus(post.workspaceId, post.id, status, status === "PUBLISHED" || status === "PARTIAL" ? { publishedAt: this.d.clock.now() } : {});
  }
}
