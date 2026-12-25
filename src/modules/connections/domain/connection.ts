import type { CapabilityMap } from "./capability";
import type { Feature, Platform } from "./features";

export const CONNECTION_STATUSES = ["DRAFT", "ACTIVE", "NEEDS_RECONNECT", "DISCONNECTED"] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

export const WIZARD_STEPS = ["checklist", "app", "system-user", "credentials", "validate", "select", "webhook", "test"] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

export interface ValidationCheckResult {
  id: string;
  label: string;
  status: "PASS" | "FAIL" | "WARN";
  detail: string;
}

export interface DiscoveredAssetSummary {
  pageId: string;
  pageName: string;
  avatarUrl: string | null;
  tasks: string[];
  instagram: { id: string; username: string | null; avatarUrl: string | null } | null;
  /** Already connected to another workspace. */
  claimedElsewhere: boolean;
  igClaimedElsewhere: boolean;
}

export interface WizardState {
  step: WizardStep;
  /** Furthest step reached; steps up to here can be revisited without losing progress. */
  reached: WizardStep;
  checklist: { bmAdmin: boolean; page: boolean; igProfessional: boolean };
  features: Feature[];
  validation: { ranAt: Date; passed: boolean; checks: ValidationCheckResult[] } | null;
  discovered: DiscoveredAssetSummary[];
  webhookSubscribedAt: Date | null;
}

/** Public view of a connection: secrets are never included, only masks. */
export interface MetaConnection {
  id: string;
  workspaceId: string;
  connector: "FACEBOOK_SYSTEM_USER";
  graphVersion: string;
  appId: string | null;
  appSecretMask: string | null;
  tokenMask: string | null;
  webhookKey: string;
  scopes: string[];
  tokenExpiresAt: Date | null;
  systemUserId: string | null;
  status: ConnectionStatus;
  statusReason: string | null;
  lastCheckedAt: Date | null;
  wizard: WizardState;
  createdAt: Date;
  updatedAt: Date;
}

/** Decrypted credentials: only ever held in server memory for a Meta call. */
export interface ConnectionSecrets {
  appId: string;
  appSecret: string;
  accessToken: string;
  verifyToken: string;
}

export const SOCIAL_ACCOUNT_STATUSES = ["ACTIVE", "NEEDS_RECONNECT", "REMOVED"] as const;
export type SocialAccountStatus = (typeof SOCIAL_ACCOUNT_STATUSES)[number];

export interface SocialAccount {
  id: string;
  workspaceId: string;
  connectionId: string;
  platform: Platform;
  externalId: string;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  /** For Instagram: the Facebook Page it is linked to. */
  linkedPageId: string | null;
  pageTasks: string[];
  capabilities: CapabilityMap;
  status: SocialAccountStatus;
  createdAt: Date;
  updatedAt: Date;
}

export function emptyWizard(): WizardState {
  return {
    step: "checklist",
    reached: "checklist",
    checklist: { bmAdmin: false, page: false, igProfessional: false },
    features: ["PAGE_PUBLISH", "IG_PUBLISH", "INSIGHTS"],
    validation: null,
    discovered: [],
    webhookSubscribedAt: null,
  };
}
