import type { MetaConnector, MetaConnectorAppAdmin, ConnectorCredentials, DiscoveredPage } from "@/integrations/meta/connector";
import { MetaApiError, MetaNetworkError } from "@/integrations/meta/errors";
import type { AuditService } from "@/modules/audit/services/audit.service";
import type { Actor } from "@/modules/auth/domain/actor";
import type { NotificationService } from "@/modules/notifications/services/notification.service";
import type { PlanRepository } from "@/modules/plans/repositories/plan.repository";
import type { WorkspaceRepository } from "@/modules/users/repositories/workspace.repository";
import type { Clock } from "@/shared/clock";
import { maskSecret, type SecretBox } from "@/shared/crypto/encryption";
import { randomToken } from "@/shared/crypto/tokens";
import type { UnitOfWork } from "@/shared/db/unit-of-work";
import { ConflictError, ExternalServiceError, NotFoundError, QuotaExceededError, ValidationError } from "@/shared/errors";
import { RATE_LIMITS, type RateLimiter } from "@/shared/rate-limit/rate-limiter";
import { parseInput } from "@/shared/validation/zod";
import { evaluateCapability, markTestFailed, markVerified, type CapabilityMap } from "../domain/capability";
import {
  emptyWizard,
  WIZARD_STEPS,
  type DiscoveredAssetSummary,
  type MetaConnection,
  type SocialAccount,
  type ValidationCheckResult,
  type WizardState,
  type WizardStep,
} from "../domain/connection";
import {
  FEATURE_DEFINITIONS,
  featuresForPlatform,
  pageWebhookFields,
  requiredPageTasks,
  requiredScopes,
  type Feature,
  type Platform,
} from "../domain/features";
import type { MetaConnectionRepository } from "../repositories/meta-connection.repository";
import type { NewSocialAccount, SocialAccountClaimRepository, SocialAccountRepository } from "../repositories/social-account.repository";
import {
  checklistSchema,
  credentialsSchema,
  declareAdvancedAccessSchema,
  featuresSchema,
  selectAssetsSchema,
  stepSchema,
  tokenUpdateSchema,
} from "../schemas/connection.schemas";

export type ConnectorFactory = (graphVersion: string) => MetaConnector & MetaConnectorAppAdmin;

export interface ConnectionServiceDeps {
  connections: MetaConnectionRepository;
  accounts: SocialAccountRepository;
  claims: SocialAccountClaimRepository;
  plans: PlanRepository;
  workspaces: WorkspaceRepository;
  connectorFor: ConnectorFactory;
  secrets: SecretBox;
  uow: UnitOfWork;
  audit: AuditService;
  notifications: NotificationService;
  rateLimiter: RateLimiter;
  clock: Clock;
  config: { appUrl: string; graphVersion: string };
  /** Notified when a broken connection works again (resumes paused jobs). */
  listeners?: Array<{ onConnectionResumed?(workspaceId: string, connectionId: string): Promise<void> }>;
}

/** Associated data binds each ciphertext to its record, so a value copied elsewhere will not decrypt. */
export const aad = {
  appSecret: (connectionId: string) => `metaConnection:${connectionId}:appSecret`,
  token: (connectionId: string) => `metaConnection:${connectionId}:token`,
  verifyToken: (webhookKey: string) => `metaConnection:${webhookKey}:verifyToken`,
  pageToken: (workspaceId: string, platform: Platform, externalId: string) => `socialAccount:${workspaceId}:${platform}:${externalId}:pageToken`,
};

export interface ConnectionOverview {
  connection: MetaConnection | null;
  accounts: SocialAccount[];
  requiredScopes: string[];
  requiredTasks: string[];
  webhook: { callbackUrl: string; fields: string[] } | null;
}

function describeMetaError(err: unknown): string {
  if (err instanceof MetaApiError) return `${err.info.friendly} ${err.info.fix}${err.fbtraceId ? ` (Meta trace ID: ${err.fbtraceId})` : ""}`;
  if (err instanceof MetaNetworkError) return "Could not reach Meta. Check your internet connection and try again.";
  return "Unexpected error while talking to Meta.";
}

function toExternal(err: unknown): ExternalServiceError {
  if (err instanceof MetaApiError) return new ExternalServiceError(`${err.info.friendly} ${err.info.fix}`, { retryable: err.retryable, fix: err.info.fix, traceId: err.fbtraceId });
  if (err instanceof MetaNetworkError) return new ExternalServiceError("Could not reach Meta. Try again in a moment.", { retryable: true });
  throw err;
}

/**
 * The Meta connection wizard. Every method checks the actor's workspace and
 * scopes all reads and writes to it. Secrets are encrypted before storage and
 * never returned.
 */
export class ConnectionService {
  constructor(private readonly d: ConnectionServiceDeps) {}

  async overview(actor: Actor): Promise<ConnectionOverview> {
    const connection = await this.d.connections.findCurrent(actor.workspaceId);
    const accounts = connection ? await this.d.accounts.listForConnection(actor.workspaceId, connection.id) : [];
    const features = connection?.wizard.features ?? emptyWizard().features;
    return {
      connection,
      accounts,
      requiredScopes: requiredScopes(features),
      requiredTasks: requiredPageTasks(features),
      webhook: connection ? { callbackUrl: this.callbackUrl(connection.webhookKey), fields: pageWebhookFields(features) } : null,
    };
  }

  /** Creates the draft connection (with its unique webhook key and verify token) if none exists. */
  async start(actor: Actor): Promise<MetaConnection> {
    const existing = await this.d.connections.findCurrent(actor.workspaceId);
    if (existing) return existing;
    const webhookKey = randomToken(24);
    const verifyToken = randomToken(24);
    try {
      const created = await this.d.connections.createDraft({
        workspaceId: actor.workspaceId,
        webhookKey,
        verifyTokenEnc: this.d.secrets.encrypt(verifyToken, aad.verifyToken(webhookKey)),
        graphVersion: this.d.config.graphVersion,
        wizard: emptyWizard(),
      });
      await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "connection.started", target: { type: "metaConnection", id: created.id }, ip: actor.ip });
      return created;
    } catch (err) {
      // Two tabs starting at once: the unique index keeps one.
      const again = await this.d.connections.findCurrent(actor.workspaceId);
      if (again) return again;
      throw err;
    }
  }

  async saveChecklist(actor: Actor, input: unknown): Promise<MetaConnection> {
    const checklist = parseInput(checklistSchema, input);
    const conn = await this.requireCurrent(actor);
    const ready = checklist.bmAdmin && checklist.page && checklist.igProfessional;
    return this.saveWizard(actor, conn, { ...conn.wizard, checklist, step: ready ? this.furthest(conn.wizard.step, "app") : conn.wizard.step });
  }

  /** Features decide which scopes the token needs. Changing them after validation requires validating again. */
  async saveFeatures(actor: Actor, input: unknown): Promise<MetaConnection> {
    const { features } = parseInput(featuresSchema, input);
    const conn = await this.requireCurrent(actor);
    const unique = [...new Set(features)] as Feature[];
    const changed = unique.slice().sort().join() !== conn.wizard.features.slice().sort().join();
    return this.saveWizard(actor, conn, {
      ...conn.wizard,
      features: unique,
      validation: changed ? null : conn.wizard.validation,
      step: changed && WIZARD_STEPS.indexOf(conn.wizard.step) > WIZARD_STEPS.indexOf("credentials") ? "credentials" : this.furthest(conn.wizard.step, "credentials"),
    }, { resetReached: changed });
  }

  /** Move back to a step already reached. The only forward move here is past the instructions-only "app" step. */
  async goToStep(actor: Actor, rawStep: unknown): Promise<MetaConnection> {
    const step = parseInput(stepSchema, rawStep);
    const conn = await this.requireCurrent(actor);
    const target = WIZARD_STEPS.indexOf(step);
    const reached = WIZARD_STEPS.indexOf(conn.wizard.reached);
    const instructionsDone = conn.wizard.step === "app" && step === "system-user";
    if (target > reached && !instructionsDone) throw new ValidationError("Finish the current step first.");
    return this.saveWizard(actor, conn, { ...conn.wizard, step });
  }

  async saveCredentials(actor: Actor, input: unknown): Promise<MetaConnection> {
    const data = parseInput(credentialsSchema, input);
    const conn = await this.requireCurrent(actor);
    await this.d.connections.saveCredentials(actor.workspaceId, conn.id, {
      appId: data.appId,
      appSecretEnc: this.d.secrets.encrypt(data.appSecret, aad.appSecret(conn.id)),
      appSecretMask: maskSecret(data.appSecret),
      tokenEnc: this.d.secrets.encrypt(data.accessToken, aad.token(conn.id)),
      tokenMask: maskSecret(data.accessToken),
    });
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "connection.credentials_saved", target: { type: "metaConnection", id: conn.id }, ip: actor.ip, metadata: { appId: data.appId } });
    const fresh = (await this.d.connections.findById(actor.workspaceId, conn.id))!;
    return this.saveWizard(actor, fresh, { ...fresh.wizard, validation: null, discovered: [], step: "validate" }, { resetReached: true });
  }

  /** Server-side validation with one pass/fail line per check. */
  async validate(actor: Actor): Promise<MetaConnection> {
    await this.d.rateLimiter.consume([{ rule: RATE_LIMITS.connectionTestUser, subject: actor.userId }]);
    const conn = await this.requireCurrent(actor);
    const creds = await this.credentials(actor.workspaceId, conn.id);
    const connector = this.d.connectorFor(conn.graphVersion);
    const features = conn.wizard.features;
    const checks: ValidationCheckResult[] = [];
    const add = (id: string, label: string, status: ValidationCheckResult["status"], detail: string) => checks.push({ id, label, status, detail });
    let discovered: DiscoveredAssetSummary[] = [];

    add("format", "App ID and secrets look right", "PASS", "App ID is numeric; App Secret and token are filled in.");

    let tokenScopes: string[] = [];
    let tokenOk = false;
    try {
      const info = await connector.debugToken(creds);
      if (!info.valid) {
        add("token", "Token is valid", "FAIL", info.errorMessage ? `Meta says: ${info.errorMessage}` : "Meta says this token is not valid. Generate a new one.");
      } else if (info.appId !== creds.appId) {
        add("token", "Token is valid", "FAIL", "This token was generated for a different app. Generate it from the System User with this app selected.");
      } else {
        tokenOk = true;
        tokenScopes = info.scopes;
        add("token", "Token is valid and belongs to this app", "PASS", `App ${creds.appId}.`);
        if (info.expiresAt && info.expiresAt.getTime() <= this.d.clock.now().getTime()) {
          tokenOk = false;
          add("expiry", "Token has not expired", "FAIL", "The token has expired. Generate a new System User token.");
        } else if (info.expiresAt) {
          add("expiry", "Token expiry", "WARN", `This token expires on ${info.expiresAt.toISOString().slice(0, 10)}. A System User token set to never expire is recommended.`);
        } else {
          add("expiry", "Token expiry", "PASS", "This token does not expire by time.");
        }
        await this.d.connections.updateTokenInfo(actor.workspaceId, conn.id, { scopes: info.scopes, tokenExpiresAt: info.expiresAt, systemUserId: info.userId });
      }
    } catch (err) {
      add(
        "token",
        "Token is valid",
        "FAIL",
        err instanceof MetaApiError && (err.info.category === "AUTH" || err.code === 101 || err.code === 100)
          ? "Meta rejected the App ID or App Secret. Copy both again from App settings → Basic."
          : describeMetaError(err),
      );
    }

    if (tokenOk) {
      const needed = requiredScopes(features);
      const missing = needed.filter((s) => !tokenScopes.includes(s));
      add(
        "scopes",
        "Token has the scopes for the features you chose",
        missing.length ? "FAIL" : "PASS",
        missing.length ? `Missing: ${missing.join(", ")}. Generate a new token with these scopes ticked.` : `Granted: ${needed.join(", ")}.`,
      );
      const extra = ["business_management", "ads_management", "ads_read"].filter((s) => tokenScopes.includes(s));
      if (extra.length) add("extra-scopes", "No unneeded powerful scopes", "WARN", `The token also has ${extra.join(", ")}. The features you chose do not need them; a token without them is safer.`);

      try {
        await connector.whoAmI(creds);
        add("proof", "Calls are signed with appsecret_proof", "PASS", "Meta accepted a signed request.");
      } catch (err) {
        add("proof", "Calls are signed with appsecret_proof", "FAIL", describeMetaError(err));
      }

      try {
        const pages = await connector.discoverPages(creds);
        discovered = await this.summarise(actor.workspaceId, pages);
        add("pages", "Pages found", pages.length ? "PASS" : "FAIL", pages.length ? `${pages.length} Page(s): ${pages.map((p) => p.name).join(", ")}.` : "No Pages are assigned to this System User. Assign your Page in Business Settings → System users → Assign assets.");

        const needsIg = features.some((f) => FEATURE_DEFINITIONS[f].platform === "INSTAGRAM");
        const igCount = pages.filter((p) => p.instagram).length;
        if (needsIg) {
          add(
            "instagram",
            "Linked Instagram accounts found",
            igCount ? "PASS" : "FAIL",
            igCount
              ? `${igCount} Instagram professional account(s) linked to these Pages.`
              : "None of these Pages has a linked Instagram professional account. Link it in the Page settings (Linked accounts), and assign the Instagram account to the System User.",
          );
        }

        const tasks = requiredPageTasks(features);
        if (pages.length && tasks.length) {
          const lacking = pages.filter((p) => !p.tasks.includes("MANAGE") && tasks.some((t) => !p.tasks.includes(t)));
          add(
            "tasks",
            "System User has the needed tasks on each Page",
            lacking.length === 0 ? "PASS" : lacking.length === pages.length ? "FAIL" : "WARN",
            lacking.length === 0
              ? `Tasks: ${tasks.join(", ")}.`
              : `${lacking.map((p) => `${p.name} (has ${p.tasks.join(", ") || "none"})`).join("; ")} need ${tasks.join(", ")}. Give the System User full control or these tasks on the Page.`,
          );
        }

        const claimed = discovered.filter((a) => a.claimedElsewhere || a.igClaimedElsewhere);
        add(
          "ownership",
          "Accounts are not connected to another workspace",
          claimed.length === 0 ? "PASS" : claimed.length === discovered.length ? "FAIL" : "WARN",
          claimed.length === 0
            ? "None of these accounts is used by another workspace."
            : `${claimed.map((c) => c.pageName).join(", ")} already belong to another workspace and cannot be selected here.`,
        );
      } catch (err) {
        add("pages", "Pages found", "FAIL", describeMetaError(err));
      }
    }

    const passed = checks.every((c) => c.status !== "FAIL");
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "connection.validated", target: { type: "metaConnection", id: conn.id }, ip: actor.ip, metadata: { passed } });
    const fresh = (await this.d.connections.findById(actor.workspaceId, conn.id))!;
    return this.saveWizard(actor, fresh, {
      ...fresh.wizard,
      validation: { ranAt: this.d.clock.now(), passed, checks },
      discovered,
      step: passed ? this.furthest("validate", "select") : "validate",
    }, { resetReached: true });
  }

  /** Creates social accounts for the chosen Pages and Instagram accounts, with encrypted Page tokens. */
  async selectAssets(actor: Actor, input: unknown): Promise<MetaConnection> {
    const data = parseInput(selectAssetsSchema, input);
    const conn = await this.requireCurrent(actor);
    if (!conn.wizard.validation?.passed) throw new ValidationError("Run the validation step first.");
    const creds = await this.credentials(actor.workspaceId, conn.id);

    let pages: DiscoveredPage[];
    try {
      pages = await this.d.connectorFor(conn.graphVersion).discoverPages(creds);
    } catch (err) {
      throw toExternal(err);
    }
    const pageIds = new Set(data.pageIds);
    const igIds = new Set(data.instagramIds);
    const chosenPages = pages.filter((p) => pageIds.has(p.id));
    const chosenIg = pages.filter((p) => p.instagram && igIds.has(p.instagram.id));
    if (chosenPages.length !== pageIds.size || chosenIg.length !== igIds.size) {
      throw new ValidationError("Some selected accounts are no longer available to this token. Validate again.");
    }

    await this.assertUnclaimed(actor.workspaceId, "FACEBOOK", [...pageIds]);
    await this.assertUnclaimed(actor.workspaceId, "INSTAGRAM", [...igIds]);

    const workspace = await this.d.workspaces.findForOwner(actor.workspaceId, actor.userId);
    if (!workspace) throw new NotFoundError();
    const plan = await this.d.plans.findById(workspace.planId);
    const limit = plan?.limits.accounts ?? null;
    const total = chosenPages.length + chosenIg.length;
    if (limit !== null && total > limit) {
      throw new QuotaExceededError(`Your ${plan?.name ?? ""} plan allows ${limit} connected account(s). You selected ${total}.`);
    }

    const now = this.d.clock.now();
    const scopes = conn.scopes;
    const features = conn.wizard.features;
    const build = (platform: Platform, page: DiscoveredPage): NewSocialAccount => {
      const externalId = platform === "FACEBOOK" ? page.id : page.instagram!.id;
      const capabilities: CapabilityMap = {};
      for (const f of featuresForPlatform(platform, features)) {
        capabilities[f] = evaluateCapability(f, { grantedScopes: scopes, pageTasks: page.tasks, now });
      }
      if (!page.accessToken) throw new ValidationError(`Meta did not return a Page token for ${page.name}. Check the System User's access to it.`);
      return {
        platform,
        externalId,
        name: platform === "FACEBOOK" ? page.name : page.instagram!.name ?? page.instagram!.username ?? externalId,
        username: platform === "INSTAGRAM" ? page.instagram!.username : null,
        avatarUrl: platform === "FACEBOOK" ? page.avatarUrl : page.instagram!.avatarUrl,
        linkedPageId: platform === "INSTAGRAM" ? page.id : null,
        pageTokenEnc: this.d.secrets.encrypt(page.accessToken, aad.pageToken(actor.workspaceId, platform, externalId)),
        pageTasks: page.tasks,
        capabilities,
      };
    };
    const accounts = [...chosenPages.map((p) => build("FACEBOOK", p)), ...chosenIg.map((p) => build("INSTAGRAM", p))];

    try {
      await this.d.uow.run(async (tx) => {
        await this.d.accounts.releaseExcept(actor.workspaceId, conn.id, accounts.map((a) => ({ platform: a.platform, externalId: a.externalId })), { tx });
        await this.d.accounts.upsertMany(actor.workspaceId, conn.id, accounts, { tx });
      });
    } catch (err) {
      if (typeof err === "object" && err !== null && (err as { code?: unknown }).code === 11000) {
        throw new ConflictError("One of these accounts was just connected to another workspace.");
      }
      throw err;
    }
    await this.d.audit.record({
      actorId: actor.userId,
      workspaceId: actor.workspaceId,
      action: "connection.assets_selected",
      target: { type: "metaConnection", id: conn.id },
      ip: actor.ip,
      metadata: { pages: chosenPages.length, instagram: chosenIg.length },
    });
    return this.saveWizard(actor, conn, { ...conn.wizard, step: this.furthest(conn.wizard.step, "webhook") });
  }

  /** The verify token is shown only while setting up (or right after rotating it). */
  async webhookDetails(actor: Actor): Promise<{ callbackUrl: string; deletionCallbackUrl: string; verifyToken: string | null; verifyTokenMask: string; pageFields: string[] }> {
    const conn = await this.requireCurrent(actor);
    const secrets = await this.d.connections.getSecrets(actor.workspaceId, conn.id);
    if (!secrets) throw new NotFoundError();
    const verifyToken = this.d.secrets.decrypt(secrets.verifyTokenEnc, aad.verifyToken(conn.webhookKey));
    return {
      callbackUrl: this.callbackUrl(conn.webhookKey),
      deletionCallbackUrl: `${this.d.config.appUrl}/api/meta/data-deletion/${conn.webhookKey}`,
      verifyToken: conn.status === "DRAFT" ? verifyToken : null,
      verifyTokenMask: maskSecret(verifyToken),
      pageFields: pageWebhookFields(conn.wizard.features),
    };
  }

  /** Subscribes each selected Page to the fields its features need. */
  async subscribeWebhooks(actor: Actor): Promise<{ subscribed: number; skipped: string | null }> {
    const conn = await this.requireCurrent(actor);
    const fields = pageWebhookFields(conn.wizard.features);
    const creds = await this.credentials(actor.workspaceId, conn.id);
    const connector = this.d.connectorFor(conn.graphVersion);
    const accounts = await this.d.accounts.listForConnection(actor.workspaceId, conn.id);
    let subscribed = 0;
    if (fields.length) {
      // Facebook Login setup: Instagram events also need the linked Page subscribed.
      const pages = new Map<string, string>();
      for (const a of accounts) {
        const pageId = a.platform === "FACEBOOK" ? a.externalId : a.linkedPageId;
        if (pageId && !pages.has(pageId)) pages.set(pageId, a.id);
      }
      for (const [pageId, accountId] of pages) {
        const token = await this.pageToken(actor.workspaceId, accountId);
        try {
          await connector.subscribePage(creds, pageId, token, fields);
          subscribed += 1;
        } catch (err) {
          throw toExternal(err);
        }
      }
    }
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "connection.webhooks_subscribed", target: { type: "metaConnection", id: conn.id }, ip: actor.ip, metadata: { pages: subscribed } });
    await this.saveWizard(actor, conn, { ...conn.wizard, webhookSubscribedAt: this.d.clock.now(), step: this.furthest(conn.wizard.step, "test") });
    return { subscribed, skipped: fields.length ? null : "None of the features you chose needs Page webhooks." };
  }

  /**
   * Optional: configure the app's Page webhook (callback URL + verify token)
   * through the API instead of the dashboard. Meta verifies the callback URL
   * immediately, so APP_URL must be publicly reachable over HTTPS.
   */
  async configureAppWebhook(actor: Actor): Promise<void> {
    const conn = await this.requireCurrent(actor);
    if (!this.d.config.appUrl.startsWith("https://")) {
      throw new ValidationError("Meta needs a public HTTPS callback URL. Set APP_URL to your public https address first.");
    }
    const fields = pageWebhookFields(conn.wizard.features);
    if (!fields.length) throw new ValidationError("None of the features you chose needs Page webhooks.");
    const creds = await this.credentials(actor.workspaceId, conn.id);
    const secrets = (await this.d.connections.getSecrets(actor.workspaceId, conn.id))!;
    const verifyToken = this.d.secrets.decrypt(secrets.verifyTokenEnc, aad.verifyToken(conn.webhookKey));
    try {
      await this.d.connectorFor(conn.graphVersion).configureAppWebhook(creds, { object: "page", callbackUrl: this.callbackUrl(conn.webhookKey), verifyToken, fields });
    } catch (err) {
      throw toExternal(err);
    }
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "connection.app_webhook_configured", target: { type: "metaConnection", id: conn.id }, ip: actor.ip });
  }

  /** Runs read-only live tests, updates every capability and activates the connection. */
  async runCapabilityTest(actor: Actor): Promise<SocialAccount[]> {
    await this.d.rateLimiter.consume([{ rule: RATE_LIMITS.connectionTestUser, subject: actor.userId }]);
    const conn = await this.requireCurrent(actor);
    const creds = await this.credentials(actor.workspaceId, conn.id);
    const connector = this.d.connectorFor(conn.graphVersion);
    const accounts = await this.d.accounts.listForConnection(actor.workspaceId, conn.id);
    if (!accounts.length) throw new ValidationError("Select at least one account first.");
    const now = this.d.clock.now();

    for (const account of accounts) {
      const token = await this.pageToken(actor.workspaceId, account.id);
      const caps: CapabilityMap = {};
      for (const f of featuresForPlatform(account.platform, conn.wizard.features)) {
        caps[f] = evaluateCapability(f, { grantedScopes: conn.scopes, pageTasks: account.pageTasks, previous: account.capabilities[f], now });
      }
      const probe = async (feature: Feature, test: () => Promise<unknown>, verifies: boolean) => {
        const rec = caps[feature];
        if (!rec || rec.state === "MISSING_SCOPE" || rec.state === "BLOCKED" || rec.state === "NEEDS_ADVANCED_ACCESS") return;
        try {
          await test();
          if (verifies) caps[feature] = markVerified(rec, now);
        } catch (err) {
          const permanent = err instanceof MetaApiError && (err.info.category === "PERMISSION" || err.info.category === "AUTH");
          caps[feature] = markTestFailed(rec, now, `Live test failed: ${describeMetaError(err)}`, permanent);
        }
      };
      if (account.platform === "INSTAGRAM") {
        await probe("IG_PUBLISH", () => connector.instagramPublishingLimit(creds, account.externalId, token), false);
        await probe("INSIGHTS", () => connector.testInstagramInsights(creds, account.externalId, token), false);
        await probe("IG_COMMENTS", () => connector.testInstagramCommentsRead(creds, account.externalId, token), true);
      } else {
        await probe("PAGE_COMMENTS", () => connector.testPageCommentsRead(creds, account.externalId, token), true);
      }
      // Messenger, Instagram messages and comment webhooks are verified by real
      // incoming events from people with no app role (see recordLiveEvent).
      await this.d.accounts.updateCapabilities(actor.workspaceId, account.id, caps);
    }

    await this.d.connections.setStatus(actor.workspaceId, conn.id, "ACTIVE", null, now);
    await this.d.accounts.setStatusForConnection(actor.workspaceId, conn.id, "ACTIVE");
    await this.saveWizard(actor, conn, { ...conn.wizard, step: "test" });
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "connection.activated", target: { type: "metaConnection", id: conn.id }, ip: actor.ip });
    return this.d.accounts.listForConnection(actor.workspaceId, conn.id);
  }

  /** The user says Meta approved Advanced Access. The feature still needs a live event before it unlocks. */
  async declareAdvancedAccess(actor: Actor, input: unknown): Promise<SocialAccount> {
    const data = parseInput(declareAdvancedAccessSchema, input);
    const account = await this.d.accounts.findById(actor.workspaceId, data.accountId);
    if (!account) throw new NotFoundError();
    const def = FEATURE_DEFINITIONS[data.feature];
    if (def.initialState !== "NEEDS_ADVANCED_ACCESS" || def.platform !== account.platform) throw new ValidationError("This feature does not need an Advanced Access declaration.");
    const conn = await this.requireCurrent(actor);
    const now = this.d.clock.now();
    const prev = account.capabilities[data.feature];
    const next = evaluateCapability(data.feature, {
      grantedScopes: conn.scopes,
      pageTasks: account.pageTasks,
      previous: { ...(prev ?? { state: "NEEDS_ADVANCED_ACCESS", reason: "", checkedAt: now }), advancedAccessDeclaredAt: now, verifiedAt: null },
      now,
    });
    await this.d.accounts.updateCapabilities(actor.workspaceId, account.id, { ...account.capabilities, [data.feature]: next });
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "connection.advanced_access_declared", target: { type: "socialAccount", id: account.id }, ip: actor.ip, metadata: { feature: data.feature } });
    return (await this.d.accounts.findById(actor.workspaceId, account.id))!;
  }

  /** Replace the token (for NEEDS_RECONNECT or to add scopes). Must belong to the same app. */
  async updateToken(actor: Actor, input: unknown): Promise<MetaConnection> {
    const { accessToken } = parseInput(tokenUpdateSchema, input);
    await this.d.rateLimiter.consume([{ rule: RATE_LIMITS.connectionTestUser, subject: actor.userId }]);
    const conn = await this.requireCurrent(actor);
    const old = await this.credentials(actor.workspaceId, conn.id);
    const creds: ConnectorCredentials = { ...old, accessToken };
    const connector = this.d.connectorFor(conn.graphVersion);

    let info;
    try {
      info = await connector.debugToken(creds);
    } catch (err) {
      throw toExternal(err);
    }
    if (!info.valid) throw new ValidationError("Meta says this token is not valid.", { accessToken: ["Meta says this token is not valid."] });
    if (info.appId !== creds.appId) throw new ValidationError("This token belongs to a different app.", { accessToken: ["This token belongs to a different app."] });
    const missing = requiredScopes(conn.wizard.features).filter((s) => !info.scopes.includes(s));
    if (missing.length) throw new ValidationError(`The token is missing: ${missing.join(", ")}.`, { accessToken: [`Missing scopes: ${missing.join(", ")}`] });

    await this.d.connections.saveToken(actor.workspaceId, conn.id, { tokenEnc: this.d.secrets.encrypt(accessToken, aad.token(conn.id)), tokenMask: maskSecret(accessToken) });
    await this.d.connections.updateTokenInfo(actor.workspaceId, conn.id, { scopes: info.scopes, tokenExpiresAt: info.expiresAt, systemUserId: info.userId });

    // Refresh Page tokens and tasks for the accounts already selected.
    let pages: DiscoveredPage[];
    try {
      pages = await connector.discoverPages(creds);
    } catch (err) {
      throw toExternal(err);
    }
    const now = this.d.clock.now();
    for (const account of await this.d.accounts.listForConnection(actor.workspaceId, conn.id)) {
      const page = pages.find((p) => p.id === (account.platform === "FACEBOOK" ? account.externalId : account.linkedPageId));
      if (!page?.accessToken) continue;
      await this.d.accounts.updatePageToken(actor.workspaceId, account.id, this.d.secrets.encrypt(page.accessToken, aad.pageToken(actor.workspaceId, account.platform, account.externalId)), page.tasks);
      const caps: CapabilityMap = {};
      for (const f of featuresForPlatform(account.platform, conn.wizard.features)) {
        caps[f] = evaluateCapability(f, { grantedScopes: info.scopes, pageTasks: page.tasks, previous: account.capabilities[f], now });
      }
      await this.d.accounts.updateCapabilities(actor.workspaceId, account.id, caps);
    }

    const wasBroken = conn.status === "NEEDS_RECONNECT";
    if (conn.status !== "DRAFT") {
      await this.d.connections.setStatus(actor.workspaceId, conn.id, "ACTIVE", null, now);
      await this.d.accounts.setStatusForConnection(actor.workspaceId, conn.id, "ACTIVE");
    }
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "connection.token_updated", target: { type: "metaConnection", id: conn.id }, ip: actor.ip });
    if (wasBroken) {
      for (const l of this.d.listeners ?? []) await l.onConnectionResumed?.(actor.workspaceId, conn.id);
      await this.d.notifications.notify({ workspaceId: actor.workspaceId, type: "CONNECTION_RESTORED", title: "Meta connection restored", body: "Your Meta connection works again. Paused jobs will resume.", link: "/app/connections" });
    }
    return (await this.d.connections.findById(actor.workspaceId, conn.id))!;
  }

  /** Disconnects: unsubscribes Pages (best effort), releases accounts and erases the stored secrets. */
  async disconnect(actor: Actor): Promise<void> {
    const conn = await this.requireCurrent(actor);
    const accounts = await this.d.accounts.listForConnection(actor.workspaceId, conn.id);
    const secrets = await this.d.connections.getSecrets(actor.workspaceId, conn.id);
    if (secrets?.appSecretEnc && secrets.tokenEnc) {
      const creds = await this.credentials(actor.workspaceId, conn.id);
      const connector = this.d.connectorFor(conn.graphVersion);
      for (const a of accounts.filter((x) => x.platform === "FACEBOOK")) {
        try {
          await connector.unsubscribePage(creds, a.externalId, await this.pageToken(actor.workspaceId, a.id));
        } catch {
          /* best effort: the token may already be revoked */
        }
      }
    }
    await this.d.uow.run(async (tx) => {
      await this.d.accounts.releaseAllForConnection(actor.workspaceId, conn.id, { tx });
      await this.d.connections.disconnect(actor.workspaceId, conn.id, { tx });
    });
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "connection.disconnected", target: { type: "metaConnection", id: conn.id }, ip: actor.ip });
  }

  // ---- helpers -------------------------------------------------------------

  private callbackUrl(webhookKey: string): string {
    return `${this.d.config.appUrl}/api/webhooks/meta/${webhookKey}`;
  }

  private furthest(current: WizardStep, candidate: WizardStep): WizardStep {
    return WIZARD_STEPS.indexOf(candidate) > WIZARD_STEPS.indexOf(current) ? candidate : current;
  }

  private async requireCurrent(actor: Actor): Promise<MetaConnection> {
    const conn = await this.d.connections.findCurrent(actor.workspaceId);
    if (!conn) throw new NotFoundError("Start the connection wizard first.");
    return conn;
  }

  /**
   * Saves wizard state. `reached` only grows, unless `resetReached` is set
   * (new features or credentials make later steps invalid).
   */
  private async saveWizard(actor: Actor, conn: MetaConnection, wizard: WizardState, opts: { resetReached?: boolean } = {}): Promise<MetaConnection> {
    const reached = opts.resetReached ? wizard.step : this.furthest(conn.wizard.reached, wizard.step);
    const updated = await this.d.connections.updateWizard(actor.workspaceId, conn.id, { ...wizard, reached });
    if (!updated) throw new NotFoundError();
    return updated;
  }

  private async credentials(workspaceId: string, connectionId: string): Promise<ConnectorCredentials> {
    const s = await this.d.connections.getSecrets(workspaceId, connectionId);
    if (!s?.appId || !s.appSecretEnc || !s.tokenEnc) throw new ValidationError("Enter your App ID, App Secret and token first.");
    return {
      appId: s.appId,
      appSecret: this.d.secrets.decrypt(s.appSecretEnc, aad.appSecret(connectionId)),
      accessToken: this.d.secrets.decrypt(s.tokenEnc, aad.token(connectionId)),
    };
  }

  private async pageToken(workspaceId: string, accountId: string): Promise<string> {
    const account = await this.d.accounts.findById(workspaceId, accountId);
    const enc = await this.d.accounts.getPageTokenEnc(workspaceId, accountId);
    if (!account || !enc) throw new NotFoundError("This account is no longer connected.");
    return this.d.secrets.decrypt(enc, aad.pageToken(workspaceId, account.platform, account.externalId));
  }

  private async summarise(workspaceId: string, pages: DiscoveredPage[]): Promise<DiscoveredAssetSummary[]> {
    const pageClaims = await this.d.claims.findClaims("FACEBOOK", pages.map((p) => p.id));
    const igClaims = await this.d.claims.findClaims("INSTAGRAM", pages.flatMap((p) => (p.instagram ? [p.instagram.id] : [])));
    const elsewhere = (claims: Array<{ externalId: string; workspaceId: string }>, id: string) => claims.some((c) => c.externalId === id && c.workspaceId !== workspaceId);
    return pages.map((p) => ({
      pageId: p.id,
      pageName: p.name,
      avatarUrl: p.avatarUrl,
      tasks: p.tasks,
      instagram: p.instagram ? { id: p.instagram.id, username: p.instagram.username, avatarUrl: p.instagram.avatarUrl } : null,
      claimedElsewhere: elsewhere(pageClaims, p.id),
      igClaimedElsewhere: p.instagram ? elsewhere(igClaims, p.instagram.id) : false,
    }));
  }

  private async assertUnclaimed(workspaceId: string, platform: Platform, ids: string[]): Promise<void> {
    const claims = await this.d.claims.findClaims(platform, ids);
    if (claims.some((c) => c.workspaceId !== workspaceId)) {
      throw new ConflictError("One of the selected accounts is already connected to a different workspace.");
    }
  }
}
