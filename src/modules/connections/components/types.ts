import type { ActionResult } from "@/shared/result";
import type { CapabilityState, Feature, Platform } from "../domain/features";
import type { ConnectionStatus, DiscoveredAssetSummary, ValidationCheckResult, WizardStep } from "../domain/connection";

/** Serialisable view passed from the server page to the client wizard. Contains no secrets. */
export interface ConnectionView {
  status: ConnectionStatus;
  statusReason: string | null;
  appId: string | null;
  appSecretMask: string | null;
  tokenMask: string | null;
  scopes: string[];
  tokenExpiresAt: string | null;
  lastCheckedAt: string | null;
  step: WizardStep;
  reached: WizardStep;
  checklist: { bmAdmin: boolean; page: boolean; igProfessional: boolean };
  features: Feature[];
  validation: { ranAt: string; passed: boolean; checks: ValidationCheckResult[] } | null;
  discovered: DiscoveredAssetSummary[];
  webhookSubscribedAt: string | null;
}

export interface AccountView {
  id: string;
  platform: Platform;
  externalId: string;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  status: string;
  capabilities: Array<{ feature: Feature; state: CapabilityState; reason: string; declared: boolean; testRunning: boolean }>;
}

export interface WebhookView {
  callbackUrl: string;
  deletionCallbackUrl: string;
  verifyToken: string | null;
  verifyTokenMask: string;
  pageFields: string[];
}

type R<T = undefined> = Promise<ActionResult<T>>;

export interface ConnectionActions {
  start: () => R;
  saveChecklist: (input: { bmAdmin: boolean; page: boolean; igProfessional: boolean }) => R;
  goToStep: (step: WizardStep) => R;
  saveFeatures: (input: { features: Feature[] }) => R;
  saveCredentials: (input: { appId: string; appSecret: string; accessToken: string }) => R;
  validate: () => R;
  selectAssets: (input: { pageIds: string[]; instagramIds: string[] }) => R;
  subscribeWebhooks: () => R<{ subscribed: number; skipped: string | null }>;
  configureAppWebhook: () => R;
  runTest: () => R;
  declareAdvancedAccess: (input: { accountId: string; feature: Feature; confirm: true }) => R;
  updateToken: (input: { accessToken: string }) => R;
  disconnect: () => R;
  startLiveTest: (input: { accountId: string; feature: Feature; confirmNoRole: true }) => R;
}
