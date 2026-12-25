import type { DailyPosts } from "../domain/analytics";

/** Tenant-scoped aggregates over the workspace's own data. */
export interface AnalyticsRepository {
  postsByDay(workspaceId: string, from: Date, to: Date, timezone: string): Promise<DailyPosts[]>;
  postTotals(workspaceId: string, from: Date, to: Date): Promise<{ published: number; failed: number; needsReview: number }>;
  messageTotals(workspaceId: string, from: Date, to: Date): Promise<{ inbound: number; outbound: number; automated: number; comments: number }>;
  automationTotals(workspaceId: string, from: Date, to: Date): Promise<{ fired: number; skipped: number; failed: number }>;
  getSnapshot(workspaceId: string, accountId: string, key: string): Promise<{ metrics: Record<string, number>; fetchedAt: Date } | null>;
  saveSnapshot(workspaceId: string, accountId: string, key: string, metrics: Record<string, number>, at: Date): Promise<void>;
  deleteForWorkspace(workspaceId: string): Promise<void>;
}
