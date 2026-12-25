import { systemClock } from "@/shared/clock";
import { argon2PasswordHasher } from "@/shared/crypto/password";
import { MongoUnitOfWork } from "@/shared/db/mongo-unit-of-work";
import { getEnv } from "@/shared/env";
import { RateLimiter } from "@/shared/rate-limit/rate-limiter";
import { MongoRateLimitStore } from "@/shared/rate-limit/rate-limit.mongo.repository";
import { DevOutboxMailer } from "@/integrations/mail/dev-outbox.mailer";
import type { Mailer } from "@/integrations/mail/mailer";
import { SmtpMailer } from "@/integrations/mail/smtp.mailer";
import { MongoAdminAuditLogRepository, MongoAuditLogRepository } from "@/modules/audit/repositories/audit-log.mongo.repository";
import { AuditService } from "@/modules/audit/services/audit.service";
import { MongoAuthTokenRepository } from "@/modules/auth/repositories/auth-token.mongo.repository";
import { MongoSessionRepository } from "@/modules/auth/repositories/session.mongo.repository";
import { AccountService, type TenantDataExporter, type TenantDataPurger } from "@/modules/auth/services/account.service";
import { AuthService } from "@/modules/auth/services/auth.service";
import { MongoPlanRepository } from "@/modules/plans/repositories/plan.mongo.repository";
import { MongoUsageCounterRepository } from "@/modules/plans/repositories/usage-counter.mongo.repository";
import { UsageService } from "@/modules/plans/services/usage.service";
import { MongoAdminUserRepository } from "@/modules/users/repositories/admin-user.mongo.repository";
import { MongoUserRepository } from "@/modules/users/repositories/user.mongo.repository";
import { MongoWorkspaceOwnerRepository, MongoWorkspaceRepository } from "@/modules/users/repositories/workspace.mongo.repository";
import { getSecretBox } from "@/shared/crypto/encryption";
import { SystemUserConnector } from "@/integrations/meta/system-user.connector";
import { MongoConnectionHealthRepository, MongoMetaConnectionRepository, MongoWebhookConnectionLookup } from "@/modules/connections/repositories/meta-connection.mongo.repository";
import { MongoSocialAccountClaimRepository, MongoSocialAccountRepository } from "@/modules/connections/repositories/social-account.mongo.repository";
import { CapabilityService } from "@/modules/connections/services/capability.service";
import { ConnectionService } from "@/modules/connections/services/connection.service";
import { HealthCheckService } from "@/modules/connections/services/health-check.service";
import { MongoNotificationRepository } from "@/modules/notifications/repositories/notification.mongo.repository";
import { NotificationService } from "@/modules/notifications/services/notification.service";
import { WebhookVerificationService } from "@/modules/webhooks/services/webhook-verification.service";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import ffprobeStatic from "ffprobe-static";
import { MediaProcessor } from "@/integrations/media/processor";
import { MetaGraphClient } from "@/integrations/meta/graph-client";
import { MetaUsageTracker } from "@/integrations/meta/usage-tracker";
import { LocalDiskStorage } from "@/integrations/storage/local.storage";
import { S3Storage } from "@/integrations/storage/s3.storage";
import type { ObjectStorage } from "@/integrations/storage/storage";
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
import { MongoAnalyticsRepository } from "@/modules/analytics/repositories/analytics.mongo.repository";
import { AnalyticsService } from "@/modules/analytics/services/analytics.service";
import { MongoAdminConnectionRepository } from "@/modules/connections/repositories/meta-connection.mongo.repository";
import { PlatformSettingsService } from "@/modules/settings/services/platform-settings.service";
import { AdminService } from "@/modules/users/services/admin.service";
import { MongoInboxDeletionRepository } from "@/modules/inbox/repositories/inbox.mongo.repository";
import { MongoDeletionRequestRepository } from "@/modules/webhooks/repositories/deletion-request.mongo.repository";
import { DataDeletionService } from "@/modules/webhooks/services/data-deletion.service";
import { MongoAdminWorkspaceRepository } from "@/modules/users/repositories/workspace.mongo.repository";

/** S3/R2 when configured; otherwise a local folder outside the project (development only). */
export function createStorage(): ObjectStorage {
  const env = getEnv();
  if (env.S3_BUCKET && env.S3_REGION && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY) {
    return new S3Storage({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      bucket: env.S3_BUCKET,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      publicBaseUrl: env.MEDIA_PUBLIC_URL,
    });
  }
  const dir = env.DEV_MEDIA_DIR ?? path.join(os.homedir(), ".automation-dev-media");
  // Signing key derived from the active encryption key, so no extra secret is needed in development.
  const key = createHash("sha256").update("local-media:").update(env.ENCRYPTION_KEYS.get(Math.max(...env.ENCRYPTION_KEYS.keys()))!).digest();
  return new LocalDiskStorage(dir, env.APP_URL, key);
}

const usageTracker = new MetaUsageTracker();
import { AdminOverviewService } from "@/modules/users/services/admin-overview.service";
import { WorkspaceService } from "@/modules/users/services/workspace.service";
import { APP_NAME } from "@/shared/app-name";



/**
 * Composition root: the only place that picks concrete implementations.
 * Services receive repository interfaces and never import Mongoose.
 */
function createMailer(): Mailer {
  const env = getEnv();
  if (env.SMTP_HOST && env.SMTP_PORT && env.MAIL_FROM) {
    return new SmtpMailer({ host: env.SMTP_HOST, port: env.SMTP_PORT, user: env.SMTP_USER, pass: env.SMTP_PASS, from: env.MAIL_FROM });
  }
  // Env validation refuses this in production.
  return new DevOutboxMailer();
}

export function buildServices() {
  const env = getEnv();
  const clock = systemClock;
  const uow = new MongoUnitOfWork();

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
    workspaceOwners: new MongoWorkspaceOwnerRepository(),
    metaConnections: new MongoMetaConnectionRepository(),
    webhookLookup: new MongoWebhookConnectionLookup(),
    connectionHealth: new MongoConnectionHealthRepository(),
    socialAccounts: new MongoSocialAccountRepository(),
    socialAccountClaims: new MongoSocialAccountClaimRepository(),
    notifications: new MongoNotificationRepository(),
    mediaAssets: new MongoMediaAssetRepository(),
    posts: new MongoPostRepository(),
    postTargets: new MongoPostTargetRepository(),
    jobs: new MongoJobQueueRepository(),
    templates: new MongoTemplateRepository(),
    aiGenerations: new MongoAiGenerationRepository(),
    adminAiUsage: new MongoAdminAiUsageRepository(),
    autopilot: new MongoAutopilotRepository(),
    settings: new MongoSettingsRepository(),
    workspaceOwnerIds: new MongoWorkspaceOwnerIdRepository(),
    inbox: new MongoInboxRepository(),
    automations: new MongoAutomationRepository(),
    webhookEvents: new MongoWebhookEventRepository(),
    analytics: new MongoAnalyticsRepository(),
    adminWorkspaces: new MongoAdminWorkspaceRepository(),
    adminConnections: new MongoAdminConnectionRepository(),
  };
  const storage = createStorage();
  const processor = new MediaProcessor(env.FFPROBE_PATH ?? ffprobeStatic.path);
  const secrets = getSecretBox();
  const connectorFor = (graphVersion: string) => new SystemUserConnector({ version: graphVersion });

  const rateLimiter = new RateLimiter(new MongoRateLimitStore(), () => clock.now());
  const audit = new AuditService(repos.auditLogs);
  const mailer = createMailer();

  const purgers: TenantDataPurger[] = [
    { name: "usage", purgeWorkspace: (id, tx) => repos.usageCounters.deleteForWorkspace(id, { tx }) },
    { name: "auditLogs", purgeWorkspace: (id, tx) => repos.auditLogs.deleteForWorkspace(id, { tx }) },
    { name: "socialAccounts", purgeWorkspace: (id, tx) => repos.socialAccounts.deleteForWorkspace(id, { tx }) },
    { name: "metaConnections", purgeWorkspace: (id, tx) => repos.metaConnections.deleteForWorkspace(id, { tx }) },
    { name: "notifications", purgeWorkspace: (id, tx) => repos.notifications.deleteForWorkspace(id, { tx }) },
    { name: "posts", purgeWorkspace: (id, tx) => repos.posts.deleteForWorkspace(id, { tx }) },
    { name: "mediaAssets", purgeWorkspace: (id, tx) => repos.mediaAssets.deleteForWorkspace(id, { tx }) },
    { name: "jobs", purgeWorkspace: (id) => repos.jobs.deleteForWorkspace(id) },
    { name: "templates", purgeWorkspace: (id, tx) => repos.templates.deleteForWorkspace(id, { tx }) },
    { name: "aiGenerations", purgeWorkspace: (id, tx) => repos.aiGenerations.deleteForWorkspace(id, { tx }) },
    { name: "autopilot", purgeWorkspace: (id, tx) => repos.autopilot.deleteForWorkspace(id, { tx }) },
    { name: "inbox", purgeWorkspace: (id, tx) => repos.inbox.deleteForWorkspace(id, { tx }) },
    { name: "automations", purgeWorkspace: (id, tx) => repos.automations.deleteForWorkspace(id, { tx }) },
    { name: "webhookEvents", purgeWorkspace: (id, tx) => repos.webhookEvents.deleteForWorkspace(id, { tx }) },
    { name: "analytics", purgeWorkspace: (id) => repos.analytics.deleteForWorkspace(id) },
  ];
  const exporters: TenantDataExporter[] = [
    { name: "usage", exportWorkspace: (id) => repos.usageCounters.listForWorkspace(id) },
    { name: "auditLogs", exportWorkspace: (id) => repos.auditLogs.exportForWorkspace(id, 5000) },
    // Public views only: encrypted secrets and Page tokens are never exported.
    { name: "metaConnection", exportWorkspace: (id) => repos.metaConnections.findCurrent(id) },
    { name: "socialAccounts", exportWorkspace: (id) => repos.socialAccounts.listForWorkspace(id, { includeRemoved: true }) },
    { name: "notifications", exportWorkspace: async (id) => (await repos.notifications.listForWorkspace(id, { limit: 100 })).items },
    { name: "posts", exportWorkspace: (id) => repos.posts.exportForWorkspace(id, 5000) },
    { name: "templates", exportWorkspace: (id) => repos.templates.list(id) },
    { name: "aiGenerations", exportWorkspace: (id) => repos.aiGenerations.listRecent(id, 500) },
    { name: "autopilot", exportWorkspace: (id) => repos.autopilot.get(id) },
    { name: "inbox", exportWorkspace: (id) => repos.inbox.exportForWorkspace(id, 5000) },
    { name: "automations", exportWorkspace: (id) => repos.automations.list(id) },
    { name: "media", exportWorkspace: async (id) => (await repos.mediaAssets.list(id, {}, { limit: 100 })).items.map(({ key: _k, thumbKey: _t, ...rest }) => rest) },
  ];

  const notifications = new NotificationService(
    repos.notifications,
    mailer,
    { ownerEmail: (id) => repos.workspaceOwners.findOwnerEmail(id) },
    clock,
    { appUrl: env.APP_URL, appName: APP_NAME },
  );

  const jobService = new JobService(repos.jobs, clock);
  const usage = new UsageService(repos.plans, repos.usageCounters, clock);
  const capabilities = new CapabilityService(repos.socialAccounts, clock);
  const media = new MediaService({
    assets: repos.mediaAssets,
    storage,
    processor,
    plans: repos.plans,
    workspaces: repos.workspaces,
    rateLimiter,
    audit,
    isAssetInUse: (ws, id) => repos.posts.isMediaInUse(ws, id),
  });
  const health = new HealthCheckService({
    connections: repos.metaConnections,
    health: repos.connectionHealth,
    accounts: repos.socialAccounts,
    connectorFor,
    secrets,
    notifications,
    audit,
    clock,
  });
  health.addListener(jobService);
  const platform = new PlatformSettingsService(repos.settings, audit, clock);
  const aiClientFor = (apiKey: string) => new OpenAiClient(apiKey, { baseURL: env.OPENAI_BASE_URL });
  const aiSettings = new AiSettingsService(repos.settings, secrets, audit, env.OPENAI_API_KEY, aiClientFor, repos.adminAiUsage, clock);
  const templates = new TemplateService(repos.templates);
  const ai = new AiService({ settings: aiSettings, clientFor: aiClientFor, generations: repos.aiGenerations, templates, workspaces: repos.workspaces, usage, media, rateLimiter, audit, flags: platform });
  const automations = new AutomationService({ rules: repos.automations, accounts: repos.socialAccounts, plans: repos.plans, workspaces: repos.workspaces, audit, clock });
  const credentials = new ConnectionCredentialService(repos.metaConnections, repos.socialAccounts, secrets);
  const graphClientFor = (version: string, appId: string, appSecret: string) => new MetaGraphClient({ version, appSecret, onUsage: (u) => usageTracker.record(appId, u) });
  const policy = new MessagingPolicyService({
    inbox: repos.inbox,
    accounts: repos.socialAccounts,
    capabilities,
    credentials,
    media,
    settings: (ws) => automations.settings(ws),
    clientFor: graphClientFor,
    clock,
  });
  const engine = new AutomationEngine({ rules: repos.automations, inbox: repos.inbox, policy, ai, notifications, clock, flags: platform });
  const posts = new PostService({
    posts: repos.posts,
    targets: repos.postTargets,
    accounts: repos.socialAccounts,
    assets: repos.mediaAssets,
    workspaces: repos.workspaces,
    usage,
    jobs: jobService,
    uow,
    audit,
    clock,
    flags: platform,
  });

  const services = {
    auth: new AuthService({
      users: repos.users,
      workspaces: repos.workspaces,
      plans: repos.plans,
      sessions: repos.sessions,
      authTokens: repos.authTokens,
      hasher: argon2PasswordHasher,
      mailer,
      uow,
      audit,
      rateLimiter,
      clock,
      config: { appUrl: env.APP_URL, appName: APP_NAME },
    }),
    account: new AccountService({
      users: repos.users,
      workspaces: repos.workspaces,
      sessions: repos.sessions,
      authTokens: repos.authTokens,
      hasher: argon2PasswordHasher,
      uow,
      audit,
      rateLimiter,
      clock,
      purgers,
      exporters,
      afterPurge: [(id) => media.purgeObjects(id)],
    }),
    workspaces: new WorkspaceService(repos.workspaces),
    usage,
    adminOverview: new AdminOverviewService(repos.adminUsers, repos.adminAuditLogs, clock),
    audit,
    notifications,
    connections: new ConnectionService({
      connections: repos.metaConnections,
      accounts: repos.socialAccounts,
      claims: repos.socialAccountClaims,
      plans: repos.plans,
      workspaces: repos.workspaces,
      connectorFor,
      secrets,
      uow,
      audit,
      notifications,
      rateLimiter,
      clock,
      config: { appUrl: env.APP_URL, graphVersion: env.META_GRAPH_VERSION },
      listeners: [jobService],
    }),
    capabilities,
    health,
    webhookVerification: new WebhookVerificationService(repos.webhookLookup, secrets),
    jobs: jobService,
    media,
    posts,
    publish: new PublishService({
      posts: repos.posts,
      targets: repos.postTargets,
      capabilities,
      credentials,
      media,
      clientFor: graphClientFor,
      usage: usageTracker,
      notifications,
      clock,
      flags: platform,
    }),
    aiSettings,
    templates,
    ai,
    automations,
    policy,
    inbox: new InboxService({ inbox: repos.inbox, policy, audit, clock }),
    webhookIngest: new WebhookIngestService({ lookup: repos.webhookLookup, accounts: repos.socialAccounts, events: repos.webhookEvents, jobs: jobService, secrets, clock }),
    webhookProcess: new WebhookProcessService({
      events: repos.webhookEvents,
      accounts: repos.socialAccounts,
      inbox: repos.inbox,
      automations,
      engine,
      capabilities,
      workspaces: repos.workspaces,
      owners: repos.workspaceOwnerIds,
      clock,
    }),
    autopilot: new AutopilotService({
      repo: repos.autopilot,
      accounts: repos.socialAccounts,
      workspaces: repos.workspaces,
      owners: repos.workspaceOwnerIds,
      ai,
      posts,
      postRepo: repos.posts,
      notifications,
      audit,
      clock,
      flags: platform,
    }),
    dataDeletion: new DataDeletionService({ lookup: repos.webhookLookup, inbox: new MongoInboxDeletionRepository(), requests: new MongoDeletionRequestRepository(), secrets, audit, clock, appUrl: env.APP_URL }),
    platform,
    analytics: new AnalyticsService({ repo: repos.analytics, accounts: repos.socialAccounts, workspaces: repos.workspaces, credentials, clientFor: graphClientFor, clock }),
    admin: new AdminService({
      users: repos.adminUsers,
      workspaces: repos.adminWorkspaces,
      sessions: repos.sessions,
      plans: repos.plans,
      connections: repos.adminConnections,
      jobs: repos.jobs,
      webhooks: repos.webhookEvents,
      auditLogs: repos.adminAuditLogs,
      audit,
      clock,
    }),
  };

  return { services, rateLimiter, repos, storage };
}

export type Services = ReturnType<typeof buildServices>;
