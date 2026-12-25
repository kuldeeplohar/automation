import { MetaGraphClient, GRAPH_HOST, type GraphClientOptions } from "./graph-client";
import type {
  AppWebhookConfig,
  ConnectorCredentials,
  MetaConnectorAppAdmin,
  DiscoveredPage,
  MetaConnector,
  PublishingLimit,
  TokenInfo,
} from "./connector";
import { MetaApiError } from "./errors";

interface DebugTokenResponse {
  data?: {
    app_id?: string;
    user_id?: string;
    is_valid?: boolean;
    expires_at?: number;
    data_access_expires_at?: number;
    scopes?: string[];
    error?: { message?: string; code?: number; subcode?: number };
  };
}

interface AccountsResponse {
  data?: Array<{
    id: string;
    name?: string;
    access_token?: string;
    tasks?: string[];
    picture?: { data?: { url?: string } };
    instagram_business_account?: { id: string; username?: string; name?: string; profile_picture_url?: string };
  }>;
  paging?: { cursors?: { after?: string }; next?: string };
}

const epochToDate = (value: number | undefined): Date | null => (value && value > 0 ? new Date(value * 1000) : null);

/**
 * The user's own Business app + a System User token from the same Business
 * portfolio, on graph.facebook.com.
 */
export class SystemUserConnector implements MetaConnector, MetaConnectorAppAdmin {
  readonly kind = "FACEBOOK_SYSTEM_USER" as const;
  readonly host = GRAPH_HOST;

  constructor(private readonly base: Omit<GraphClientOptions, "appSecret">) {}

  private client(creds: ConnectorCredentials): MetaGraphClient {
    return new MetaGraphClient({ ...this.base, appSecret: creds.appSecret });
  }

  async debugToken(creds: ConnectorCredentials): Promise<TokenInfo> {
    // The app access token is `{app-id}|{app-secret}`; no appsecret_proof for it.
    const client = new MetaGraphClient({ ...this.base });
    const res = await client.get<DebugTokenResponse>("/debug_token", { input_token: creds.accessToken }, `${creds.appId}|${creds.appSecret}`);
    const d = res.data ?? {};
    return {
      valid: d.is_valid === true,
      appId: d.app_id ?? null,
      userId: d.user_id ?? null,
      expiresAt: epochToDate(d.expires_at),
      dataAccessExpiresAt: epochToDate(d.data_access_expires_at),
      scopes: Array.isArray(d.scopes) ? d.scopes : [],
      errorMessage: d.error?.message ?? null,
    };
  }

  async whoAmI(creds: ConnectorCredentials): Promise<{ id: string; name: string | null }> {
    const me = await this.client(creds).get<{ id: string; name?: string }>("/me", { fields: "id,name" }, creds.accessToken);
    return { id: me.id, name: me.name ?? null };
  }

  async discoverPages(creds: ConnectorCredentials): Promise<DiscoveredPage[]> {
    const client = this.client(creds);
    const pages: DiscoveredPage[] = [];
    let after: string | undefined;
    for (let i = 0; i < 20; i++) {
      const res = await client.get<AccountsResponse>(
        "/me/accounts",
        {
          fields: "id,name,access_token,tasks,picture{url},instagram_business_account{id,username,name,profile_picture_url}",
          limit: 100,
          after,
        },
        creds.accessToken,
      );
      for (const p of res.data ?? []) {
        pages.push({
          id: p.id,
          name: p.name ?? p.id,
          avatarUrl: p.picture?.data?.url ?? null,
          tasks: Array.isArray(p.tasks) ? p.tasks : [],
          accessToken: p.access_token ?? null,
          instagram: p.instagram_business_account
            ? {
                id: p.instagram_business_account.id,
                username: p.instagram_business_account.username ?? null,
                name: p.instagram_business_account.name ?? null,
                avatarUrl: p.instagram_business_account.profile_picture_url ?? null,
              }
            : null,
        });
      }
      after = res.paging?.next ? res.paging.cursors?.after : undefined;
      if (!after) break;
    }
    return pages;
  }

  async subscribePage(creds: ConnectorCredentials, pageId: string, pageToken: string, fields: string[]): Promise<void> {
    const res = await this.client(creds).post<{ success?: boolean }>(
      `/${encodeURIComponent(pageId)}/subscribed_apps`,
      { subscribed_fields: fields.join(",") },
      pageToken,
    );
    if (res.success !== true) throw new MetaApiError({ message: "Subscription was not confirmed" }, 200);
  }

  async unsubscribePage(creds: ConnectorCredentials, pageId: string, pageToken: string): Promise<void> {
    await this.client(creds).delete(`/${encodeURIComponent(pageId)}/subscribed_apps`, {}, pageToken);
  }

  async instagramPublishingLimit(creds: ConnectorCredentials, igUserId: string, pageToken: string): Promise<PublishingLimit> {
    const res = await this.client(creds).get<{
      data?: Array<{ quota_usage?: number; config?: { quota_total?: number; quota_duration?: number } }>;
    }>(`/${encodeURIComponent(igUserId)}/content_publishing_limit`, { fields: "quota_usage,config" }, pageToken);
    const row = res.data?.[0];
    return {
      quotaUsage: row?.quota_usage ?? 0,
      // Meta's docs mention both 100 and 50 posts per 24 h: trust the API, fall back to 50.
      quotaTotal: row?.config?.quota_total ?? 50,
      quotaDurationSeconds: row?.config?.quota_duration ?? 86_400,
    };
  }

  async testPageCommentsRead(creds: ConnectorCredentials, pageId: string, pageToken: string): Promise<void> {
    await this.client(creds).get(`/${encodeURIComponent(pageId)}/feed`, { fields: "id,comments.limit(1){id}", limit: 3 }, pageToken);
  }

  async testInstagramCommentsRead(creds: ConnectorCredentials, igUserId: string, pageToken: string): Promise<void> {
    await this.client(creds).get(`/${encodeURIComponent(igUserId)}/media`, { fields: "id,comments.limit(1){id}", limit: 3 }, pageToken);
  }

  async testInstagramInsights(creds: ConnectorCredentials, igUserId: string, pageToken: string): Promise<void> {
    await this.client(creds).get(`/${encodeURIComponent(igUserId)}/insights`, { metric: "reach", period: "day" }, pageToken);
  }

  async configureAppWebhook(creds: ConnectorCredentials, config: AppWebhookConfig): Promise<void> {
    const client = new MetaGraphClient({ ...this.base });
    const res = await client.post<{ success?: boolean }>(
      `/${encodeURIComponent(creds.appId)}/subscriptions`,
      { object: config.object, callback_url: config.callbackUrl, verify_token: config.verifyToken, fields: config.fields.join(","), include_values: true },
      `${creds.appId}|${creds.appSecret}`,
    );
    if (res.success !== true) throw new MetaApiError({ message: "Webhook subscription was not confirmed" }, 200);
  }
}
