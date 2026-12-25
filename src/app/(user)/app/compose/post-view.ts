import "server-only";
import type { PostView } from "@/modules/posts/components/types";
import type { PostWithTargets } from "@/modules/posts/services/post.service";
import { utcToLocalInput } from "@/shared/time";

/** Serialisable view of a post for client components. */
export function toPostView(p: PostWithTargets): PostView {
  return {
    id: p.id,
    content: p.content,
    link: p.link,
    mediaIds: p.mediaIds,
    altText: p.altText,
    scheduledAt: p.scheduledAt?.toISOString() ?? null,
    scheduledLocal: p.scheduledAt ? utcToLocalInput(p.scheduledAt, p.timezone) : null,
    status: p.status,
    source: p.source,
    publishedAt: p.publishedAt?.toISOString() ?? null,
    updatedAt: p.updatedAt.toISOString(),
    targets: p.targets.map((t) => ({
      id: t.id,
      socialAccountId: t.socialAccountId,
      platform: t.platform,
      format: t.format,
      captionOverride: t.captionOverride,
      status: t.status,
      externalPostId: t.externalPostId,
      permalink: t.permalink,
      attempts: t.attempts,
      lastError: t.lastError ? { code: t.lastError.code, message: t.lastError.message, fix: t.lastError.fix, traceId: t.lastError.traceId } : null,
      publishedAt: t.publishedAt?.toISOString() ?? null,
    })),
  };
}

