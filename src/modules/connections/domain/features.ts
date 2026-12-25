/**
 * Features a user can turn on, the scopes and Page tasks each needs, and the
 * state a feature starts in on Standard Access. Shared by the wizard UI and
 * the services, so both enforce the same rules.
 */

export const FEATURES = [
  "PAGE_PUBLISH",
  "IG_PUBLISH",
  "INSIGHTS",
  "PAGE_COMMENTS",
  "IG_COMMENTS",
  "MESSENGER",
  "IG_MESSAGES",
  "IG_COMMENT_WEBHOOKS",
] as const;
export type Feature = (typeof FEATURES)[number];

export const PLATFORMS = ["FACEBOOK", "INSTAGRAM"] as const;
export type Platform = (typeof PLATFORMS)[number];

export const CAPABILITY_STATES = ["AVAILABLE", "MISSING_SCOPE", "NEEDS_ADVANCED_ACCESS", "UNVERIFIED", "BLOCKED"] as const;
export type CapabilityState = (typeof CAPABILITY_STATES)[number];

/** Always needed: finding Pages and their linked Instagram accounts. */
export const DISCOVERY_SCOPES = ["pages_show_list", "pages_read_engagement", "instagram_basic"] as const;

export interface FeatureDefinition {
  feature: Feature;
  platform: Platform;
  label: string;
  description: string;
  scopes: readonly string[];
  /** Page tasks the System User needs on the Page (for Instagram: on the linked Page). */
  pageTasks: readonly string[];
  /** Page webhook fields this feature needs. */
  webhookFields: readonly string[];
  /** Where it starts after a successful validation on Standard Access. */
  initialState: Extract<CapabilityState, "AVAILABLE" | "UNVERIFIED" | "NEEDS_ADVANCED_ACCESS">;
  /** What must happen before it becomes AVAILABLE. */
  unlockHint?: string;
  /** Plain-language App Review checklist for locked features. */
  reviewChecklist?: readonly string[];
}

export const FEATURE_DEFINITIONS: Record<Feature, FeatureDefinition> = {
  PAGE_PUBLISH: {
    feature: "PAGE_PUBLISH",
    platform: "FACEBOOK",
    label: "Facebook Page publishing",
    description: "Post text, links, photos, videos and Reels to your Page, now or on a schedule.",
    scopes: ["pages_manage_posts"],
    pageTasks: ["CREATE_CONTENT"],
    webhookFields: [],
    initialState: "AVAILABLE",
  },
  IG_PUBLISH: {
    feature: "IG_PUBLISH",
    platform: "INSTAGRAM",
    label: "Instagram publishing",
    description: "Publish images, carousels, Reels and Stories, now or on a schedule.",
    scopes: ["instagram_content_publish"],
    pageTasks: ["CREATE_CONTENT"],
    webhookFields: [],
    initialState: "AVAILABLE",
  },
  INSIGHTS: {
    feature: "INSIGHTS",
    platform: "INSTAGRAM",
    label: "Instagram insights",
    description: "Reach, impressions and engagement for your Instagram account and posts.",
    scopes: ["instagram_manage_insights"],
    pageTasks: ["ANALYZE"],
    webhookFields: [],
    initialState: "AVAILABLE",
  },
  PAGE_COMMENTS: {
    feature: "PAGE_COMMENTS",
    platform: "FACEBOOK",
    label: "Facebook comments",
    description: "List and reply to comments on your Page posts.",
    scopes: ["pages_manage_engagement", "pages_read_user_content"],
    pageTasks: ["MODERATE"],
    webhookFields: ["feed"],
    initialState: "UNVERIFIED",
    unlockHint: "Unlocks after a live test reads comments on your Page.",
  },
  IG_COMMENTS: {
    feature: "IG_COMMENTS",
    platform: "INSTAGRAM",
    label: "Instagram comments (manual)",
    description: "List and reply to comments on your Instagram posts from the panel.",
    scopes: ["instagram_manage_comments"],
    pageTasks: ["MODERATE"],
    webhookFields: [],
    initialState: "UNVERIFIED",
    unlockHint: "Unlocks after a live test reads comments on your Instagram posts.",
  },
  MESSENGER: {
    feature: "MESSENGER",
    platform: "FACEBOOK",
    label: "Messenger auto-reply",
    description: "Automatic replies to people who message your Page, within Meta's 24-hour window.",
    scopes: ["pages_messaging", "pages_manage_metadata"],
    pageTasks: ["MESSAGING"],
    webhookFields: ["messages", "messaging_postbacks"],
    initialState: "UNVERIFIED",
    unlockHint: "Unlocks after someone with no role on your app messages your Page and the panel receives it.",
    reviewChecklist: [
      "On Standard Access, only people with a role on your app can trigger messages. Ask a friend without a role to test.",
      "For messages from the public, request Advanced Access for pages_messaging in App Review.",
      "Your app must be Live.",
    ],
  },
  IG_MESSAGES: {
    feature: "IG_MESSAGES",
    platform: "INSTAGRAM",
    label: "Instagram message auto-reply",
    description: "Automatic replies to Instagram direct messages, within Meta's 24-hour window.",
    scopes: ["instagram_manage_messages", "pages_manage_metadata"],
    pageTasks: ["MESSAGING"],
    webhookFields: ["messages"],
    initialState: "UNVERIFIED",
    unlockHint: "Unlocks after a real message from someone with no role on your app is received. Messages from the public may need Advanced Access.",
    reviewChecklist: [
      "Request Advanced Access for instagram_manage_messages in App Review.",
      "Turn on 'Allow access to messages' in the Instagram app (Settings → Messages and story replies → Message controls → Connected tools).",
      "Your app must be Live, and Business Verification may be required.",
    ],
  },
  IG_COMMENT_WEBHOOKS: {
    feature: "IG_COMMENT_WEBHOOKS",
    platform: "INSTAGRAM",
    label: "Instagram comment automation and comment-to-DM",
    description: "React to new Instagram comments automatically, including one private reply per comment.",
    scopes: ["instagram_manage_comments", "instagram_manage_messages", "pages_manage_metadata"],
    pageTasks: ["MODERATE", "MESSAGING"],
    webhookFields: [],
    initialState: "NEEDS_ADVANCED_ACCESS",
    unlockHint: "Meta requires Advanced Access for Instagram comments webhooks. After approval, a live comment test must pass.",
    reviewChecklist: [
      "Complete Business Verification for your Business portfolio.",
      "Request Advanced Access for instagram_manage_comments (and instagram_manage_messages for comment-to-DM) in App Review.",
      "Switch the app to Live mode.",
      "In the app dashboard, subscribe the Instagram webhook object to the 'comments' field with this panel's callback URL.",
      "Your Instagram account must be public.",
      "Come back here and mark Advanced Access as approved, then run the live test.",
    ],
  },
};

export const META_TASKS = ["MANAGE", "CREATE_CONTENT", "MODERATE", "MESSAGING", "ADVERTISE", "ANALYZE"] as const;

export function requiredScopes(features: readonly Feature[]): string[] {
  const set = new Set<string>(DISCOVERY_SCOPES);
  for (const f of features) for (const s of FEATURE_DEFINITIONS[f].scopes) set.add(s);
  return [...set].sort();
}

export function requiredPageTasks(features: readonly Feature[]): string[] {
  const set = new Set<string>();
  for (const f of features) for (const t of FEATURE_DEFINITIONS[f].pageTasks) set.add(t);
  return [...set].sort();
}

export function pageWebhookFields(features: readonly Feature[]): string[] {
  const set = new Set<string>();
  for (const f of features) for (const w of FEATURE_DEFINITIONS[f].webhookFields) set.add(w);
  return [...set].sort();
}

export function featuresForPlatform(platform: Platform, features: readonly Feature[]): Feature[] {
  return features.filter((f) => FEATURE_DEFINITIONS[f].platform === platform);
}
