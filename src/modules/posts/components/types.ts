import type { CapabilityState, Platform } from "@/modules/connections/domain/features";
import type { PostFormat, RuleIssue } from "@/modules/media/domain/media-rules";
import type { ActionResult } from "@/shared/result";
import type { PostStatus, TargetStatus } from "../domain/post";

export interface ComposerAccount {
  id: string;
  platform: Platform;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  connected: boolean;
  publishState: CapabilityState | null;
  publishReason: string | null;
}

export interface TargetView {
  id: string;
  socialAccountId: string;
  platform: Platform;
  format: PostFormat;
  captionOverride: string | null;
  status: TargetStatus;
  externalPostId: string | null;
  permalink: string | null;
  attempts: number;
  lastError: { code: string; message: string; fix: string | null; traceId: string | null } | null;
  publishedAt: string | null;
}

export interface PostView {
  id: string;
  content: string;
  link: string | null;
  mediaIds: string[];
  altText: string | null;
  scheduledAt: string | null;
  scheduledLocal: string | null;
  status: PostStatus;
  source: string;
  publishedAt: string | null;
  updatedAt: string;
  targets: TargetView[];
}

export interface ValidationView {
  ok: boolean;
  post: RuleIssue[];
  targets: Array<{ socialAccountId: string; accountName: string; issues: RuleIssue[] }>;
}

export interface DraftInput {
  postId: string | null;
  content: string;
  link: string | null;
  mediaIds: string[];
  altText: string | null;
  targets: Array<{ socialAccountId: string; format: PostFormat; captionOverride: string | null }>;
  scheduledLocal: string | null;
}

export interface ComposerActions {
  saveDraft: (input: DraftInput) => Promise<ActionResult<PostView>>;
  validate: (postId: string, scheduledLocal: string | null) => Promise<ActionResult<ValidationView>>;
  schedule: (input: { postId: string; scheduledLocal: string }) => Promise<ActionResult<PostView>>;
  publishNow: (postId: string) => Promise<ActionResult<PostView>>;
}
