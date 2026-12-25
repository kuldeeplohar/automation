import type { AutomationEngine } from "@/modules/automations/services/automation-engine";
import type { AutomationService } from "@/modules/automations/services/automation.service";
import type { Feature } from "@/modules/connections/domain/features";
import type { SocialAccountRepository } from "@/modules/connections/repositories/social-account.repository";
import type { CapabilityService } from "@/modules/connections/services/capability.service";
import type { JobOutcome } from "@/modules/jobs/domain/job";
import { isOptOut } from "@/modules/inbox/domain/inbox";
import type { InboxRepository } from "@/modules/inbox/repositories/inbox.repository";
import type { WorkspaceOwnerIdRepository, WorkspaceRepository } from "@/modules/users/repositories/workspace.repository";
import type { Clock } from "@/shared/clock";
import { logger } from "@/shared/logger";
import type { WebhookEventRepository } from "../repositories/webhook-event.repository";

/** Worker side of webhooks: store the message in the inbox, handle opt-outs and live tests, run automation. */
export class WebhookProcessService {
  constructor(
    private readonly d: {
      events: WebhookEventRepository;
      accounts: SocialAccountRepository;
      inbox: InboxRepository;
      automations: AutomationService;
      engine: AutomationEngine;
      capabilities: CapabilityService;
      workspaces: WorkspaceRepository;
      owners: WorkspaceOwnerIdRepository;
      clock: Clock;
    },
  ) {}

  async process(eventId: string): Promise<JobOutcome> {
    const stored = await this.d.events.findById(eventId);
    if (!stored || stored.status !== "RECEIVED") return { kind: "done" };
    const now = this.d.clock.now();
    const { workspaceId, event } = stored;
    const account = await this.d.accounts.findById(workspaceId, stored.accountId);
    if (!account || account.status === "REMOVED") {
      await this.d.events.markDone(eventId, "IGNORED", "Account no longer connected", now);
      return { kind: "done" };
    }

    const { contact, created } = await this.d.inbox.upsertContact(workspaceId, { accountId: account.id, platform: account.platform, scopedUserId: event.senderId, name: event.senderName, at: event.timestamp });
    const isMessage = event.kind === "message";
    const isFirstMessage = isMessage && (created || !contact.lastInboundAt);
    const conversation = await this.d.inbox.upsertConversation(workspaceId, { accountId: account.id, contactId: contact.id, platform: account.platform, at: event.timestamp, preview: event.text || (event.hasAttachment ? "[attachment]" : ""), inbound: true });
    const message = await this.d.inbox.insertMessage(workspaceId, {
      accountId: account.id,
      conversationId: conversation.id,
      contactId: contact.id,
      externalId: event.externalId,
      direction: "IN",
      kind: isMessage ? "TEXT" : "COMMENT",
      body: event.text || (event.hasAttachment ? "[attachment]" : ""),
      status: "RECEIVED",
      sentBy: "CONTACT",
      postId: event.postId,
      parentId: event.parentId,
      createdAt: event.timestamp,
    });
    if (!message) {
      // Same message delivered again (Meta retries): nothing more to do.
      await this.d.events.markDone(eventId, "IGNORED", "Duplicate message", now);
      return { kind: "done" };
    }

    // Only messages open the 24-hour window; comments do not (follow-ups need a real reply).
    const latest = isMessage && (!contact.lastInboundAt || event.timestamp > contact.lastInboundAt) ? event.timestamp : contact.lastInboundAt;
    const settings = await this.d.automations.settings(workspaceId);
    const optOut = isMessage && isOptOut(event.text, settings.optOutWords);
    const updated = await this.d.inbox.updateContact(workspaceId, contact.id, { lastInboundAt: latest, ...(optOut ? { optedOut: true, optedOutAt: now } : {}) });

    const feature: Feature | null = isMessage ? (account.platform === "FACEBOOK" ? "MESSENGER" : "IG_MESSAGES") : account.platform === "INSTAGRAM" ? "IG_COMMENT_WEBHOOKS" : null;
    if (feature && (await this.d.capabilities.completeLiveTest(workspaceId, account.id, feature, event.timestamp))) {
      logger.info({ workspaceId, feature }, "Live test passed");
    }

    if (!optOut && updated && !updated.optedOut) {
      const ownerId = await this.d.owners.findOwnerId(workspaceId);
      const workspace = ownerId ? await this.d.workspaces.findForOwner(workspaceId, ownerId) : null;
      if (ownerId && workspace) {
        await this.d.engine.handle({ workspaceId, ownerId, timezone: workspace.timezone, account, contact: updated, message, eventId: stored.dedupeKey, isFirstMessage, settings });
      }
    }
    await this.d.events.markDone(eventId, "PROCESSED", optOut ? "Opted out" : null, now);
    return { kind: "done" };
  }
}
