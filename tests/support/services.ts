import type { Clock } from "@/shared/clock";
import { argon2PasswordHasher } from "@/shared/crypto/password";
import { MongoUnitOfWork } from "@/shared/db/mongo-unit-of-work";
import { RateLimiter } from "@/shared/rate-limit/rate-limiter";
import { MongoRateLimitStore } from "@/shared/rate-limit/rate-limit.mongo.repository";
import { MemoryMailer } from "@/integrations/mail/dev-outbox.mailer";
import { MongoAdminAuditLogRepository, MongoAuditLogRepository } from "@/modules/audit/repositories/audit-log.mongo.repository";
import { AuditService } from "@/modules/audit/services/audit.service";
import type { RequestContext } from "@/modules/auth/domain/request-context";
import { MongoAuthTokenRepository } from "@/modules/auth/repositories/auth-token.mongo.repository";
import { MongoSessionRepository } from "@/modules/auth/repositories/session.mongo.repository";
import { AccountService } from "@/modules/auth/services/account.service";
import { AuthService } from "@/modules/auth/services/auth.service";
import { MongoPlanRepository } from "@/modules/plans/repositories/plan.mongo.repository";
import { MongoUsageCounterRepository } from "@/modules/plans/repositories/usage-counter.mongo.repository";
import { UsageService } from "@/modules/plans/services/usage.service";
import { MongoAdminUserRepository } from "@/modules/users/repositories/admin-user.mongo.repository";
import { MongoUserRepository } from "@/modules/users/repositories/user.mongo.repository";
import { MongoWorkspaceRepository } from "@/modules/users/repositories/workspace.mongo.repository";
import { AdminOverviewService } from "@/modules/users/services/admin-overview.service";
import { WorkspaceService } from "@/modules/users/services/workspace.service";
import { MongoWorkspaceOwnerRepository } from "@/modules/users/repositories/workspace.mongo.repository";
import { SecretBox } from "@/shared/crypto/encryption";
import { SystemUserConnector } from "@/integrations/meta/system-user.connector";
import { MongoConnectionHealthRepository, MongoMetaConnectionRepository, MongoWebhookConnectionLookup } from "@/modules/connections/repositories/meta-connection.mongo.repository";
import { MongoSocialAccountClaimRepository, MongoSocialAccountRepository } from "@/modules/connections/repositories/social-account.mongo.repository";
import { CapabilityService } from "@/modules/connections/services/capability.service";
import { ConnectionService } from "@/modules/connections/services/connection.service";
import { HealthCheckService } from "@/modules/connections/services/health-check.service";
import { MongoNotificationRepository } from "@/modules/notifications/repositories/notification.mongo.repository";
import { NotificationService } from "@/modules/notifications/services/notification.service";
import { WebhookVerificationService } from "@/modules/webhooks/services/webhook-verification.service";

import ffprobeStatic from "ffprobe-static";
import { MediaProcessor } from "@/integrations/media/processor";
import { MetaGraphClient } from "@/integrations/meta/graph-client";
import { MetaUsageTracker } from "@/integrations/meta/usage-tracker";
import { MemoryStorage } from "@/integrations/storage/memory.storage";
import { ConnectionCredentialService } from "@/modules/connections/services/connection-credentials.service";
import { MongoJobQueueRepository } from "@/modules/jobs/repositories/job.mongo.repository";
import { JobService } from "@/modules/jobs/services/job.service";
import { MongoMediaAssetRepository } from "@/modules/media/repositories/media-asset.mongo.repository";
import { MediaService } from "@/modules/media/services/media.service";
import { MongoPostRepository, MongoPostTargetRepository } from "@/modules/posts/repositories/post.mongo.repository";
import { PostService } from "@/modules/posts/services/post.service";
import { PublishService } from "@/modules/posts/services/publish.service";

import { OpenAiClient } from "@/integrations/openai/openai.client";
import { MongoAdminAiUsageRepository, MongoAiGenerationRepository } from "@/modules/ai/repositories/ai-generation.mongo.repository";
import { MongoAutopilotRepository } from "@/modules/ai/repositories/autopilot.mongo.repository";
import { AiService } from "@/modules/ai/services/ai.service";
import { AutopilotService } from "@/modules/ai/services/autopilot.service";
import { MongoSettingsRepository } from "@/modules/settings/repositories/settings.mongo.repository";
import { AiSettingsService } from "@/modules/settings/services/ai-settings.service";
import { MongoTemplateRepository } from "@/modules/templates/repositories/template.mongo.repository";
import { TemplateService } from "@/modules/templates/services/template.service";
import { MongoWorkspaceOwnerIdRepository } from "@/modules/users/repositories/workspace.mongo.repository";

import { MongoInboxRepository } from "@/modules/inbox/repositories/inbox.mongo.repository";
import { InboxService } from "@/modules/inbox/services/inbox.service";
import { MessagingPolicyService } from "@/modules/inbox/services/messaging-policy.service";
import { MongoAutomationRepository } from "@/modules/automations/repositories/automation.mongo.repository";
import { AutomationEngine } from "@/modules/automations/services/automation-engine";
import { AutomationService } from "@/modules/automations/services/automation.service";
import { MongoWebhookEventRepository } from "@/modules/webhooks/repositories/webhook-event.mongo.repository";
import { WebhookIngestService } from "@/modules/webhooks/services/webhook-ingest.service";
import { WebhookProcessService } from "@/modules/webhooks/services/webhook-process.service";
import { MongoWebhookConnectionLookup as WebhookLookup } from "@/modules/connections/repositories/meta-connection.mongo.repository";

import { MongoAnalyticsRepository } from "@/modules/analytics/repositories/analytics.mongo.repository";
import { AnalyticsService } from "@/modules/analytics/services/analytics.service";
import { MongoAdminConnectionRepository } from "@/modules/connections/repositories/meta-connection.mongo.repository";
import { PlatformSettingsService } from "@/modules/settings/services/platform-settings.service";
import { AdminService } from "@/modules/users/services/admin.service";
import { MongoAdminWorkspaceRepository } from "@/modules/users/repositories/workspace.mongo.repository";

import { MongoInboxDeletionRepository } from "@/modules/inbox/repositories/inbox.mongo.repository";
import { MongoDeletionRequestRepository } from "@/modules/webhooks/repositories/deletion-request.mongo.repository";
import { DataDeletionService } from "@/modules/webhooks/services/data-deletion.service";

export const testSecretBox = new SecretBox({ activeVersion: 1, keys: new Map([[1, Buffer.alloc(32, 5)]]) });

export class TestClock implements Clock {
  constructor(private current = new Date("2026-12-23T06:30:00.000Z")) {}
  now() {
    return new Date(this.current);
  }
  advance(ms: number) {
    this.current = new Date(this.current.getTime() + ms);
  }
}

export function ctx(ip = "203.0.113.10"): RequestContext {
  return { requestId: "test-request", ip, userAgent: "vitest" };
}

/** Mirrors src/server/container.ts with test doubles for mail and time. */
export function buildTestServices(clock = new TestClock(), opts: { openAiKey?: string } = { openAiKey: "sk-test-key" }) {
  const repos = {
    users: new MongoUserRepository(),
    adminUsers: new MongoAdminUserRepository(),
    workspaces: new MongoWorkspaceRepository(),
    sessions: new MongoSessionRepository(),
    authTokens: new MongoAuthTokenRepository(),
    plans: new MongoPlanRepository(),
    usageCounters: new MongoUsageCounterRepository(),
    auditLogs: new MongoAuditLogRepository(),
    adminAuditLogs: new MongoAdminAuditLogRepository(),
    metaConnections: new MongoMetaConnectionRepository(),
    socialAccounts: new MongoSocialAccountRepository(),
    notifications: new MongoNotificationRepository(),
    mediaAssets: new MongoMediaAssetRepository(),
    posts: new MongoPostRepository(),
    postTargets: new MongoPostTargetRepository(),
    jobs: new MongoJobQueueRepository(),
  };
  const uow = new MongoUnitOfWork();
  const mailer = new MemoryMailer();
  const rateLimiter = new RateLimiter(new MongoRateLimitStore(), () => clock.now());
  const audit = new AuditService(repos.auditLogs);
  const platform = new PlatformSettingsService(new MongoSettingsRepository(), audit, clock);
  const auth = new AuthService({
    ...repos,
    hasher: argon2PasswordHasher,
    mailer,
    uow,
    audit,
    rateLimiter,
    clock,
    config: { appUrl: "http://localhost:3000", appName: "Test Panel" },
  });
  const account = new AccountService({
    ...repos,
    hasher: argon2PasswordHasher,
    uow,
    audit,
    rateLimiter,
    clock,
    purgers: [
      { name: "usage", purgeWorkspace: (id, tx) => repos.usageCounters.deleteForWorkspace(id, { tx }) },
      { name: "auditLogs", purgeWorkspace: (id, tx) => repos.auditLogs.deleteForWorkspace(id, { tx }) },
    ],
    exporters: [{ name: "usage", exportWorkspace: (id) => repos.usageCounters.listForWorkspace(id) }],
  });
  const notifications = new NotificationService(repos.notifications, mailer, new (class { ownerEmail(id: string) { return new MongoWorkspaceOwnerRepository().findOwnerEmail(id); } })(), clock, { appUrl: "http://localhost:3000", appName: "Test Panel" });
  const connectorFor = (version: string) => new SystemUserConnector({ version, timeoutMs: 5000 });
  const connections = new ConnectionService({
    connections: repos.metaConnections,
    accounts: repos.socialAccounts,
    claims: new MongoSocialAccountClaimRepository(),
    plans: repos.plans,
    workspaces: repos.workspaces,
    connectorFor,
    secrets: testSecretBox,
    uow,
    audit,
    notifications,
    rateLimiter,
    clock,
    config: { appUrl: "https://panel.example.test", graphVersion: "v26.0" },
  });
  const health = new HealthCheckService({
    connections: repos.metaConnections,
    health: new MongoConnectionHealthRepository(),
    accounts: repos.socialAccounts,
    connectorFor,
    secrets: testSecretBox,
    notifications,
    audit,
    clock,
  });
  const storage = new MemoryStorage();
  const jobs = new JobService(repos.jobs, clock);
  health.addListener(jobs);
  const usageService = new UsageService(repos.plans, repos.usageCounters, clock);
  const capabilities = new CapabilityService(repos.socialAccounts, clock);
  const media = new MediaService({
    assets: repos.mediaAssets,
    storage,
    processor: new MediaProcessor(ffprobeStatic.path),
    plans: repos.plans,
    workspaces: repos.workspaces,
    rateLimiter,
    audit,
    isAssetInUse: (ws, id) => repos.posts.isMediaInUse(ws, id),
  });
  const usageTracker = new MetaUsageTracker();
  const posts = new PostService({ posts: repos.posts, targets: repos.postTargets, accounts: repos.socialAccounts, assets: repos.mediaAssets, workspaces: repos.workspaces, usage: usageService, jobs, uow, audit, clock, flags: platform });
  const publish = new PublishService({
    posts: repos.posts,
    targets: repos.postTargets,
    capabilities,
    credentials: new ConnectionCredentialService(repos.metaConnections, repos.socialAccounts, testSecretBox),
    media,
    clientFor: (version, appId, appSecret) => new MetaGraphClient({ version, appSecret, timeoutMs: 400, onUsage: (u) => usageTracker.record(appId, u) }),
    usage: usageTracker,
    notifications,
    clock,
    sleep: async () => undefined,
    pollScheduleMs: [1, 1, 1],
    flags: platform,
  });
  const aiClientFor = (apiKey: string) => new OpenAiClient(apiKey, { timeoutMs: 5000 });
  const aiSettings = new AiSettingsService(new MongoSettingsRepository(), testSecretBox, audit, opts.openAiKey, aiClientFor, new MongoAdminAiUsageRepository(), clock);
  const templates = new TemplateService(new MongoTemplateRepository());
  const aiGenerations = new MongoAiGenerationRepository();
  const ai = new AiService({ settings: aiSettings, clientFor: aiClientFor, generations: aiGenerations, templates, workspaces: repos.workspaces, usage: usageService, media, rateLimiter, audit, flags: platform });
  const autopilotRepo = new MongoAutopilotRepository();
  const autopilot = new AutopilotService({ repo: autopilotRepo, accounts: repos.socialAccounts, workspaces: repos.workspaces, owners: new MongoWorkspaceOwnerIdRepository(), ai, posts, postRepo: repos.posts, notifications, audit, clock });
  const inboxRepo = new MongoInboxRepository();
  const automationRepo = new MongoAutomationRepository();
  const automations = new AutomationService({ rules: automationRepo, accounts: repos.socialAccounts, plans: repos.plans, workspaces: repos.workspaces, audit, clock });
  const policy = new MessagingPolicyService({
    inbox: inboxRepo,
    accounts: repos.socialAccounts,
    capabilities,
    credentials: new ConnectionCredentialService(repos.metaConnections, repos.socialAccounts, testSecretBox),
    media,
    settings: (ws) => automations.settings(ws),
    clientFor: (version, _appId, appSecret) => new MetaGraphClient({ version, appSecret, timeoutMs: 2000 }),
    clock,
  });
  const engine = new AutomationEngine({ rules: automationRepo, inbox: inboxRepo, policy, ai, notifications, clock, flags: platform });
  const webhookEvents = new MongoWebhookEventRepository();
  const webhookIngest = new WebhookIngestService({ lookup: new WebhookLookup(), accounts: repos.socialAccounts, events: webhookEvents, jobs, secrets: testSecretBox, clock });
  const webhookProcess = new WebhookProcessService({ events: webhookEvents, accounts: repos.socialAccounts, inbox: inboxRepo, automations, engine, capabilities, workspaces: repos.workspaces, owners: new MongoWorkspaceOwnerIdRepository(), clock });
  const analytics = new AnalyticsService({
    repo: new MongoAnalyticsRepository(),
    accounts: repos.socialAccounts,
    workspaces: repos.workspaces,
    credentials: new ConnectionCredentialService(repos.metaConnections, repos.socialAccounts, testSecretBox),
    clientFor: (version, _a, appSecret) => new MetaGraphClient({ version, appSecret, timeoutMs: 2000 }),
    clock,
  });
  const admin = new AdminService({
    users: repos.adminUsers,
    workspaces: new MongoAdminWorkspaceRepository(),
    sessions: repos.sessions,
    plans: repos.plans,
    connections: new MongoAdminConnectionRepository(),
    jobs: repos.jobs,
    webhooks: webhookEvents,
    auditLogs: repos.adminAuditLogs,
    audit,
    clock,
  });
  const dataDeletion = new DataDeletionService({ lookup: new WebhookLookup(), inbox: new MongoInboxDeletionRepository(), requests: new MongoDeletionRequestRepository(), secrets: testSecretBox, audit, clock, appUrl: "http://localhost:3000" });
  return {
    clock,
    repos,
    storage,
    platform,
    dataDeletion,
    analytics,
    admin,
    inboxRepo,
    automations,
    policy,
    engine,
    webhookEvents,
    webhookIngest,
    webhookProcess,
    inbox: new InboxService({ inbox: inboxRepo, policy, audit, clock }),
    aiSettings,
    templates,
    ai,
    aiGenerations,
    autopilot,
    autopilotRepo,
    jobs,
    media,
    posts,
    publish,
    usageTracker,
    notifications,
    connections,
    health,
    capabilities,
    webhookVerification: new WebhookVerificationService(new MongoWebhookConnectionLookup(), testSecretBox),
    mailer,
    auth,
    account,
    usage: usageService,
    workspaces: new WorkspaceService(repos.workspaces),
    adminOverview: new AdminOverviewService(repos.adminUsers, repos.adminAuditLogs, clock),
  };
}

export type TestServices = ReturnType<typeof buildTestServices>;

/** Pull the token out of the last email link for a path such as /verify-email. */
export function tokenFromMail(mailer: MemoryMailer, pathName: string): string {
  const message = [...mailer.sent].reverse().find((m) => m.text.includes(pathName));
  if (!message) throw new Error(`No email containing ${pathName}`);
  const match = new RegExp(`${pathName}\\?token=([A-Za-z0-9_-]+)`).exec(message.text);
  if (!match) throw new Error("No token in email");
  return match[1]!;
}

let counter = 0;
export async function createVerifiedUser(s: TestServices, overrides: { email?: string; password?: string; name?: string } = {}) {
  counter += 1;
  const email = overrides.email ?? `user${counter}-${Date.now()}@example.com`;
  const password = overrides.password ?? "correct horse battery";
  await s.auth.signUp({ name: overrides.name ?? `User ${counter}`, email, password, acceptTerms: true }, ctx(`198.51.100.${counter % 250}`));
  await s.auth.verifyEmail(tokenFromMail(s.mailer, "/verify-email"), ctx());
  const login = await s.auth.login({ email, password }, ctx(`198.51.100.${counter % 250}`));
  const workspace = await s.workspaces.primaryForUser(login.user.id);
  const session = await s.auth.authenticate(login.token);
  return { email, password, user: login.user, token: login.token, workspace, sessionId: session!.session.id };
}
