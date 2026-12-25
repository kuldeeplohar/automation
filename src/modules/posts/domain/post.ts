import type { Feature, Platform } from "@/modules/connections/domain/features";
import type { PostFormat } from "@/modules/media/domain/media-rules";

export const POST_STATUSES = ["DRAFT", "PENDING_APPROVAL", "SCHEDULED", "PUBLISHING", "PUBLISHED", "PARTIAL", "FAILED", "CANCELLED"] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

export const TARGET_STATUSES = ["DRAFT", "SCHEDULED", "PUBLISHING", "PUBLISHED", "FAILED", "NEEDS_REVIEW", "CANCELLED"] as const;
export type TargetStatus = (typeof TARGET_STATUSES)[number];

export const POST_SOURCES = ["MANUAL", "AI", "AUTOPILOT"] as const;
export type PostSource = (typeof POST_SOURCES)[number];

export interface TargetError {
  code: string;
  message: string;
  fix: string | null;
  traceId: string | null;
  retryable: boolean;
  at: Date;
}

export interface Post {
  id: string;
  workspaceId: string;
  content: string;
  link: string | null;
  mediaIds: string[];
  altText: string | null;
  scheduledAt: Date | null;
  timezone: string;
  status: PostStatus;
  source: PostSource;
  createdBy: string;
  approvedBy: string | null;
  approvedAt: Date | null;
  /** Increases on every (re)schedule; part of each publish job's idempotency key. */
  version: number;
  usagePeriod: string | null;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PostTarget {
  id: string;
  postId: string;
  workspaceId: string;
  socialAccountId: string;
  platform: Platform;
  format: PostFormat;
  captionOverride: string | null;
  status: TargetStatus;
  scheduledAt: Date | null;
  containerId: string | null;
  childContainerIds: string[];
  externalPostId: string | null;
  permalink: string | null;
  attempts: number;
  lastError: TargetError | null;
  publishAttemptStartedAt: Date | null;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export const FORMAT_FEATURE: Record<PostFormat, Feature> = {
  IG_IMAGE: "IG_PUBLISH",
  IG_CAROUSEL: "IG_PUBLISH",
  IG_REEL: "IG_PUBLISH",
  IG_STORY: "IG_PUBLISH",
  FB_POST: "PAGE_PUBLISH",
  FB_REEL: "PAGE_PUBLISH",
};

export const EDITABLE_STATUSES: readonly PostStatus[] = ["DRAFT", "PENDING_APPROVAL"];

/** Post status after its targets finished. One failed target never fails the others. */
export function rollUpStatus(targets: Pick<PostTarget, "status">[]): PostStatus {
  const live = targets.filter((t) => t.status !== "CANCELLED");
  if (!live.length) return "CANCELLED";
  if (live.some((t) => t.status === "PUBLISHING" || t.status === "SCHEDULED")) return "PUBLISHING";
  const published = live.filter((t) => t.status === "PUBLISHED").length;
  if (published === live.length) return "PUBLISHED";
  if (published === 0 && live.every((t) => t.status === "FAILED")) return "FAILED";
  return "PARTIAL";
}

export function captionFor(post: Pick<Post, "content">, target: Pick<PostTarget, "captionOverride">): string {
  return target.captionOverride ?? post.content;
}
