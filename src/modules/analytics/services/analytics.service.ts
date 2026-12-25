import { MetaApiError, MetaNetworkError } from "@/integrations/meta/errors";
import type { MetaGraphClient } from "@/integrations/meta/graph-client";
import type { Actor } from "@/modules/auth/domain/actor";
import type { SocialAccountRepository } from "@/modules/connections/repositories/social-account.repository";
import type { ConnectionCredentialService } from "@/modules/connections/services/connection-credentials.service";
import type { WorkspaceRepository } from "@/modules/users/repositories/workspace.repository";
import type { Clock } from "@/shared/clock";
import { NotFoundError, ValidationError, isDomainError } from "@/shared/errors";
import { dayKey, localToUtc } from "@/shared/time";
import { INSIGHT_METRICS, type AnalyticsSummary, type InstagramInsights } from "../domain/analytics";
import type { AnalyticsRepository } from "../repositories/analytics.repository";

const CACHE_MS = 3600_000;

export class AnalyticsService {
  constructor(
    private readonly d: {
      repo: AnalyticsRepository;
      accounts: SocialAccountRepository;
      workspaces: WorkspaceRepository;
      credentials: ConnectionCredentialService;
      clientFor: (graphVersion: string, appId: string, appSecret: string) => MetaGraphClient;
      clock: Clock;
    },
  ) {}

  /** Summary for the last `days` days in the workspace time zone. */
  async summary(actor: Actor, days: number): Promise<AnalyticsSummary> {
    if (![7, 30, 90].includes(days)) throw new ValidationError("Choose 7, 30 or 90 days.");
    const ws = await this.d.workspaces.findForOwner(actor.workspaceId, actor.userId);
    if (!ws) throw new NotFoundError();
    const today = dayKey(this.d.clock.now(), ws.timezone);
    const fromKey = new Date(Date.parse(`${today}T00:00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10);
    const from = localToUtc(`${fromKey}T00:00`, ws.timezone)!;
    const to = this.d.clock.now();
    const [byDay, totals, messages, automation] = await Promise.all([
      this.d.repo.postsByDay(actor.workspaceId, from, to, ws.timezone),
      this.d.repo.postTotals(actor.workspaceId, from, to),
      this.d.repo.messageTotals(actor.workspaceId, from, to),
      this.d.repo.automationTotals(actor.workspaceId, from, to),
    ]);
    const accounts = (await this.d.accounts.listForWorkspace(actor.workspaceId)).filter((a) => a.platform === "INSTAGRAM");
    const instagram: InstagramInsights[] = [];
    for (const acc of accounts) instagram.push(await this.insights(actor.workspaceId, acc.id, acc.username ? `@${acc.username}` : acc.name, from, to, `${days}d:${fromKey}`));
    return { from: from.toISOString(), to: to.toISOString(), posts: { ...totals, byDay }, messages, automation, instagram };
  }

  private async insights(workspaceId: string, accountId: string, label: string, from: Date, to: Date, key: string): Promise<InstagramInsights> {
    const account = await this.d.accounts.findById(workspaceId, accountId);
    const cap = account?.capabilities.INSIGHTS;
    if (!account || account.status !== "ACTIVE" || cap?.state !== "AVAILABLE") {
      return { accountId, label, metrics: null, unavailable: cap ? cap.reason : "Insights are not turned on for this account.", fetchedAt: null };
    }
    const cached = await this.d.repo.getSnapshot(workspaceId, accountId, key);
    if (cached && this.d.clock.now().getTime() - cached.fetchedAt.getTime() < CACHE_MS) {
      return { accountId, label, metrics: cached.metrics, unavailable: null, fetchedAt: cached.fetchedAt.toISOString() };
    }
    try {
      const ac = await this.d.credentials.forAccount(workspaceId, accountId);
      const client = this.d.clientFor(ac.connection.graphVersion, ac.creds.appId, ac.creds.appSecret);
      const res = await client.get<{ data?: Array<{ name: string; total_value?: { value?: number } }> }>(
        `/${encodeURIComponent(account.externalId)}/insights`,
        { metric: INSIGHT_METRICS.join(","), period: "day", metric_type: "total_value", since: Math.floor(from.getTime() / 1000), until: Math.floor(to.getTime() / 1000) },
        ac.pageToken,
      );
      const metrics: Record<string, number> = {};
      for (const row of res.data ?? []) metrics[row.name] = Number(row.total_value?.value ?? 0);
      const now = this.d.clock.now();
      await this.d.repo.saveSnapshot(workspaceId, accountId, key, metrics, now);
      return { accountId, label, metrics, unavailable: null, fetchedAt: now.toISOString() };
    } catch (err) {
      const reason = err instanceof MetaApiError ? `${err.info.friendly} ${err.info.fix}` : err instanceof MetaNetworkError ? "Could not reach Meta." : isDomainError(err) ? err.publicMessage : "Insights could not be loaded.";
      if (cached) return { accountId, label, metrics: cached.metrics, unavailable: `Showing saved figures. ${reason}`, fetchedAt: cached.fetchedAt.toISOString() };
      return { accountId, label, metrics: null, unavailable: reason, fetchedAt: null };
    }
  }
}
