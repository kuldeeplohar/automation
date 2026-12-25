import type { MetaConnector } from "@/integrations/meta/connector";
import { MetaApiError, MetaNetworkError } from "@/integrations/meta/errors";
import type { AuditService } from "@/modules/audit/services/audit.service";
import type { NotificationService } from "@/modules/notifications/services/notification.service";
import type { Clock } from "@/shared/clock";
import type { SecretBox } from "@/shared/crypto/encryption";
import { logger } from "@/shared/logger";
import { evaluateCapability, type CapabilityMap } from "../domain/capability";
import { featuresForPlatform, requiredScopes } from "../domain/features";
import type { ConnectionHealthRepository, MetaConnectionRepository } from "../repositories/meta-connection.repository";
import type { SocialAccountRepository } from "../repositories/social-account.repository";
import { aad } from "./connection.service";

/** Other modules (jobs, automations) pause or resume work when a connection breaks or recovers. */
export interface ConnectionStatusListener {
  onConnectionPaused(workspaceId: string, connectionId: string): Promise<void>;
  onConnectionResumed?(workspaceId: string, connectionId: string): Promise<void>;
}

export type HealthResult = "HEALTHY" | "NEEDS_RECONNECT" | "SKIPPED" | "ERROR";

export class HealthCheckService {
  private listeners: ConnectionStatusListener[] = [];

  constructor(
    private readonly d: {
      connections: MetaConnectionRepository;
      health: ConnectionHealthRepository;
      accounts: SocialAccountRepository;
      connectorFor: (graphVersion: string) => MetaConnector;
      secrets: SecretBox;
      notifications: NotificationService;
      audit: AuditService;
      clock: Clock;
    },
  ) {}

  addListener(listener: ConnectionStatusListener): void {
    this.listeners.push(listener);
  }

  /** Checks every active connection not checked in the last 24 hours. Called daily by the worker. */
  async runDue(limit = 200): Promise<Record<HealthResult, number>> {
    const since = new Date(this.d.clock.now().getTime() - 24 * 60 * 60 * 1000);
    const due = await this.d.health.listDue(since, limit);
    const totals: Record<HealthResult, number> = { HEALTHY: 0, NEEDS_RECONNECT: 0, SKIPPED: 0, ERROR: 0 };
    for (const target of due) totals[await this.check(target.workspaceId, target.connectionId)] += 1;
    return totals;
  }

  async check(workspaceId: string, connectionId: string): Promise<HealthResult> {
    const conn = await this.d.connections.findById(workspaceId, connectionId);
    if (!conn || conn.status !== "ACTIVE") return "SKIPPED";
    const secrets = await this.d.connections.getSecrets(workspaceId, connectionId);
    if (!secrets?.appId || !secrets.appSecretEnc || !secrets.tokenEnc) return this.broken(workspaceId, connectionId, "The stored credentials are incomplete. Enter them again.");

    const creds = {
      appId: secrets.appId,
      appSecret: this.d.secrets.decrypt(secrets.appSecretEnc, aad.appSecret(connectionId)),
      accessToken: this.d.secrets.decrypt(secrets.tokenEnc, aad.token(connectionId)),
    };
    const now = this.d.clock.now();
    try {
      const info = await this.d.connectorFor(conn.graphVersion).debugToken(creds);
      if (!info.valid) return this.broken(workspaceId, connectionId, info.errorMessage ? `The token stopped working: ${info.errorMessage}` : "The token was revoked or is no longer valid.");
      if (info.appId !== creds.appId) return this.broken(workspaceId, connectionId, "The token no longer belongs to this app.");
      if (info.expiresAt && info.expiresAt.getTime() <= now.getTime()) return this.broken(workspaceId, connectionId, "The token has expired.");
      const lost = requiredScopes(conn.wizard.features).filter((s) => conn.scopes.includes(s) && !info.scopes.includes(s));
      const missing = requiredScopes(conn.wizard.features).filter((s) => !info.scopes.includes(s));
      if (lost.length || missing.length) {
        return this.broken(workspaceId, connectionId, `The token lost these scopes: ${[...new Set([...lost, ...missing])].join(", ")}.`, info.scopes);
      }

      await this.d.connections.updateTokenInfo(workspaceId, connectionId, { scopes: info.scopes, tokenExpiresAt: info.expiresAt, systemUserId: info.userId });
      const soon = info.expiresAt && info.expiresAt.getTime() - now.getTime() < 7 * 24 * 60 * 60 * 1000;
      await this.d.connections.setStatus(workspaceId, connectionId, "ACTIVE", soon ? `The token expires on ${info.expiresAt!.toISOString().slice(0, 10)}.` : null, now);
      if (soon) {
        await this.d.notifications.notify({ workspaceId, type: "SYSTEM", title: "Meta token expires soon", body: `Your Meta token expires on ${info.expiresAt!.toISOString().slice(0, 10)}. Generate a non-expiring System User token to avoid interruptions.`, link: "/app/connections" });
      }
      return "HEALTHY";
    } catch (err) {
      if (err instanceof MetaApiError && err.info.category === "AUTH") return this.broken(workspaceId, connectionId, `${err.info.friendly} ${err.info.fix}`);
      if (err instanceof MetaApiError && (err.code === 101 || err.code === 100)) return this.broken(workspaceId, connectionId, "Meta rejected the App ID or App Secret. The app may have been deleted or its secret reset.");
      // Temporary problems: leave the status alone so the next run tries again.
      logger.warn({ err: err instanceof MetaApiError || err instanceof MetaNetworkError ? err.message : err, connectionId }, "Health check could not reach Meta");
      return "ERROR";
    }
  }

  private async broken(workspaceId: string, connectionId: string, reason: string, scopes?: string[]): Promise<HealthResult> {
    const now = this.d.clock.now();
    const conn = await this.d.connections.findById(workspaceId, connectionId);
    await this.d.connections.setStatus(workspaceId, connectionId, "NEEDS_RECONNECT", reason, now);
    await this.d.accounts.setStatusForConnection(workspaceId, connectionId, "NEEDS_RECONNECT");
    if (scopes && conn) {
      await this.d.connections.updateTokenInfo(workspaceId, connectionId, { scopes, tokenExpiresAt: conn.tokenExpiresAt, systemUserId: conn.systemUserId });
      for (const account of await this.d.accounts.listForConnection(workspaceId, connectionId)) {
        const caps: CapabilityMap = {};
        for (const f of featuresForPlatform(account.platform, conn.wizard.features)) {
          caps[f] = evaluateCapability(f, { grantedScopes: scopes, pageTasks: account.pageTasks, previous: account.capabilities[f], now });
        }
        await this.d.accounts.updateCapabilities(workspaceId, account.id, caps);
      }
    }
    for (const listener of this.listeners) {
      try {
        await listener.onConnectionPaused(workspaceId, connectionId);
      } catch (err) {
        logger.error({ err, connectionId }, "Connection pause listener failed");
      }
    }
    await this.d.audit.record({ workspaceId, action: "connection.needs_reconnect", target: { type: "metaConnection", id: connectionId }, metadata: {} });
    await this.d.notifications.notify(
      { workspaceId, type: "CONNECTION_NEEDS_RECONNECT", title: "Reconnect your Meta account", body: `${reason} Scheduled posts and automations for this connection are paused until you reconnect.`, link: "/app/connections" },
      { email: true },
    );
    return "NEEDS_RECONNECT";
  }
}
