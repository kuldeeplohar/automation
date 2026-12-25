export const USAGE_METRICS = ["posts", "aiText", "aiImages"] as const;
export type UsageMetric = (typeof USAGE_METRICS)[number];

/** `null` means unlimited. */
export interface PlanLimits {
  accounts: number | null;
  postsPerMonth: number | null;
  aiTextPerMonth: number | null;
  aiImagesPerMonth: number | null;
  automations: number | null;
  storageBytes: number | null;
}

export interface Plan {
  id: string;
  slug: string;
  name: string;
  isDefault: boolean;
  active: boolean;
  limits: PlanLimits;
  createdAt: Date;
  updatedAt: Date;
}

export interface PlanInput {
  slug: string;
  name: string;
  isDefault: boolean;
  active: boolean;
  limits: PlanLimits;
}

export const METRIC_LIMIT_KEY: Record<UsageMetric, keyof PlanLimits> = {
  posts: "postsPerMonth",
  aiText: "aiTextPerMonth",
  aiImages: "aiImagesPerMonth",
};

export const DEFAULT_PLANS: PlanInput[] = [
  {
    slug: "free",
    name: "Free",
    isDefault: true,
    active: true,
    limits: {
      accounts: 2,
      postsPerMonth: 30,
      aiTextPerMonth: 50,
      aiImagesPerMonth: 10,
      automations: 3,
      storageBytes: 500 * 1024 * 1024,
    },
  },
  {
    slug: "pro",
    name: "Pro",
    isDefault: false,
    active: true,
    limits: {
      accounts: 10,
      postsPerMonth: 500,
      aiTextPerMonth: 1000,
      aiImagesPerMonth: 200,
      automations: 50,
      storageBytes: 10 * 1024 * 1024 * 1024,
    },
  },
];

export interface UsageCounter {
  workspaceId: string;
  metric: UsageMetric;
  period: string; // YYYY-MM in the workspace timezone
  used: number;
}
