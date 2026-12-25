import type { TxOptions } from "@/shared/db/unit-of-work";
import type { Page, PageRequest } from "@/shared/pagination";
import type { PostFormat } from "@/modules/media/domain/media-rules";
import type { Platform } from "@/modules/connections/domain/features";
import type { Post, PostSource, PostStatus, PostTarget, TargetError, TargetStatus } from "../domain/post";

export interface PostInput {
  content: string;
  link: string | null;
  mediaIds: string[];
  altText: string | null;
  scheduledAt: Date | null;
  timezone: string;
}

export interface TargetInput {
  socialAccountId: string;
  platform: Platform;
  format: PostFormat;
  captionOverride: string | null;
}

export interface PostRepository {
  create(workspaceId: string, createdBy: string, source: PostSource, input: PostInput, opts?: TxOptions): Promise<Post>;
  findById(workspaceId: string, postId: string, opts?: TxOptions): Promise<Post | null>;
  update(workspaceId: string, postId: string, input: PostInput, opts?: TxOptions): Promise<Post | null>;
  /** Compare-and-set on status, so two requests cannot both move a post. */
  transition(workspaceId: string, postId: string, from: readonly PostStatus[], to: PostStatus, patch?: Partial<Pick<Post, "scheduledAt" | "approvedBy" | "approvedAt" | "usagePeriod" | "publishedAt">> & { bumpVersion?: boolean }, opts?: TxOptions): Promise<Post | null>;
  setStatus(workspaceId: string, postId: string, status: PostStatus, patch?: Partial<Pick<Post, "publishedAt">>, opts?: TxOptions): Promise<void>;
  listRange(workspaceId: string, from: Date, to: Date): Promise<Post[]>;
  list(workspaceId: string, filter: { status?: PostStatus[] }, page: PageRequest): Promise<Page<Post>>;
  delete(workspaceId: string, postId: string, opts?: TxOptions): Promise<boolean>;
  isMediaInUse(workspaceId: string, mediaId: string): Promise<boolean>;
  /** Posts from a source that are scheduled or published with a time in [from, to). */
  countScheduledBySource(workspaceId: string, source: PostSource, from: Date, to: Date): Promise<number>;
  deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void>;
  exportForWorkspace(workspaceId: string, max: number): Promise<Post[]>;
}

export interface TargetPublishPatch {
  status?: TargetStatus;
  containerId?: string | null;
  childContainerIds?: string[];
  externalPostId?: string | null;
  permalink?: string | null;
  lastError?: TargetError | null;
  publishAttemptStartedAt?: Date | null;
  publishedAt?: Date | null;
}

export interface PostTargetRepository {
  replaceForPost(workspaceId: string, postId: string, targets: TargetInput[], opts?: TxOptions): Promise<PostTarget[]>;
  listForPost(workspaceId: string, postId: string, opts?: TxOptions): Promise<PostTarget[]>;
  listForPosts(workspaceId: string, postIds: string[]): Promise<PostTarget[]>;
  findById(workspaceId: string, targetId: string): Promise<PostTarget | null>;
  setStatusForPost(workspaceId: string, postId: string, from: readonly TargetStatus[], to: TargetStatus, scheduledAt?: Date | null, opts?: TxOptions): Promise<void>;
  /** Atomically claims a target for publishing; null if it is not in an allowed status. */
  claimForPublish(workspaceId: string, targetId: string, from: readonly TargetStatus[], at: Date): Promise<PostTarget | null>;
  patch(workspaceId: string, targetId: string, patch: TargetPublishPatch): Promise<PostTarget | null>;
  countPublishedSince(workspaceId: string, socialAccountId: string, format: PostFormat, since: Date): Promise<number>;
  deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void>;
}
