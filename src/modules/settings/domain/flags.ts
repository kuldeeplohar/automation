export const FEATURE_FLAGS = ["publishing", "aiStudio", "autopilot", "automations"] as const;
export type FeatureFlag = (typeof FEATURE_FLAGS)[number];
export type FeatureFlags = Record<FeatureFlag, boolean>;
export const DEFAULT_FLAGS: FeatureFlags = { publishing: true, aiStudio: true, autopilot: true, automations: true };

export interface Announcement {
  title: string;
  body: string;
  tone: "info" | "warning";
  active: boolean;
  expiresAt: string | null;
}
