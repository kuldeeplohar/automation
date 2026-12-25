/**
 * Connection setups. Version 1 implements the "system user token from the
 * user's own Business app" setup on graph.facebook.com. Meta's Instagram API
 * with Instagram Login (graph.instagram.com) can be added as a second
 * implementation; tokens and hosts of the two setups must never be mixed.
 */

export type ConnectorKind = "FACEBOOK_SYSTEM_USER";

export interface ConnectorCredentials {
  appId: string;
  appSecret: string;
  accessToken: string;
}

export type CheckStatus = "PASS" | "FAIL" | "WARN";

export interface ValidationCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
}

export interface TokenInfo {
  valid: boolean;
  appId: string | null;
  userId: string | null;
  /** null = does not expire by time (system user tokens). */
  expiresAt: Date | null;
  dataAccessExpiresAt: Date | null;
  scopes: string[];
  errorMessage: string | null;
}

export interface DiscoveredInstagram {
  id: string;
  username: string | null;
  name: string | null;
  avatarUrl: string | null;
}

export interface DiscoveredPage {
  id: string;
  name: string;
  avatarUrl: string | null;
  tasks: string[];
  /** Page access token, to be encrypted before storage. */
  accessToken: string | null;
  instagram: DiscoveredInstagram | null;
}

export interface PublishingLimit {
  quotaUsage: number;
  quotaTotal: number;
  quotaDurationSeconds: number;
}

export interface MetaConnector {
  readonly kind: ConnectorKind;
  readonly host: string;
  debugToken(creds: ConnectorCredentials): Promise<TokenInfo>;
  /** Calls /me with appsecret_proof to prove the token and secret work together. */
  whoAmI(creds: ConnectorCredentials): Promise<{ id: string; name: string | null }>;
  discoverPages(creds: ConnectorCredentials): Promise<DiscoveredPage[]>;
  subscribePage(creds: ConnectorCredentials, pageId: string, pageToken: string, fields: string[]): Promise<void>;
  unsubscribePage(creds: ConnectorCredentials, pageId: string, pageToken: string): Promise<void>;
  instagramPublishingLimit(creds: ConnectorCredentials, igUserId: string, pageToken: string): Promise<PublishingLimit>;
  /** Read-only test that the Page token can list comments on recent posts. */
  testPageCommentsRead(creds: ConnectorCredentials, pageId: string, pageToken: string): Promise<void>;
  /** Read-only test that Instagram comments can be listed on recent media. */
  testInstagramCommentsRead(creds: ConnectorCredentials, igUserId: string, pageToken: string): Promise<void>;
  /** Read-only test of insights access. */
  testInstagramInsights(creds: ConnectorCredentials, igUserId: string, pageToken: string): Promise<void>;
}

export interface AppWebhookConfig {
  object: "page" | "instagram";
  callbackUrl: string;
  verifyToken: string;
  fields: string[];
}

export interface MetaConnectorAppAdmin {
  /** POST /{app-id}/subscriptions with the app access token. Meta calls the callback URL to verify it. */
  configureAppWebhook(creds: ConnectorCredentials, config: AppWebhookConfig): Promise<void>;
}
