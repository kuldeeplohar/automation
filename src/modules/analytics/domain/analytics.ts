export interface DailyPosts {
  day: string;
  facebook: number;
  instagram: number;
  failed: number;
}

export interface InstagramInsights {
  accountId: string;
  label: string;
  /** Totals for the range, from Meta. */
  metrics: Record<string, number> | null;
  /** Why insights are not shown (locked feature, Meta error). */
  unavailable: string | null;
  fetchedAt: string | null;
}

export interface AnalyticsSummary {
  from: string;
  to: string;
  posts: { published: number; failed: number; needsReview: number; byDay: DailyPosts[] };
  messages: { inbound: number; outbound: number; automated: number; comments: number };
  automation: { fired: number; skipped: number; failed: number };
  instagram: InstagramInsights[];
}

export const INSIGHT_METRICS = ["reach", "accounts_engaged", "total_interactions"] as const;
