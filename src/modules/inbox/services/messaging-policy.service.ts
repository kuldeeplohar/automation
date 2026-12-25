import { MetaApiError, MetaNetworkError } from "@/integrations/meta/errors";
import type { MetaGraphClient } from "@/integrations/meta/graph-client";
import { MessagingClient } from "@/integrations/meta/messaging";
import type { AutomationSettings } from "@/modules/automations/domain/automation";
import type { SocialAccount } from "@/modules/connections/domain/connection";
import type { Feature } from "@/modules/connections/domain/features";
import type { CapabilityService } from "@/modules/connections/services/capability.service";
import type { ConnectionCredentialService } from "@/modules/connections/services/connection-credentials.service";
import type { MediaService } from "@/modules/media/services/media.service";
import type { Clock } from "@/shared/clock";
import { isDomainError } from "@/shared/errors";
import { MESSAGING_WINDOW_MS, PRIVATE_REPLY_WINDOW_MS, type Contact, type Message } from "../domain/inbox";
import type { InboxRepository } from "../repositories/inbox.repository";

export type SendKind = "TEXT" | "IMAGE" | "PRIVATE_REPLY" | "PUBLIC_REPLY";

export interface SendRequest {
  workspaceId: string;
  accountId: string;
  contactId: string;
  kind: SendKind;
  text?: string | null;
  imageMediaId?: string | null;
  /** The comment being replied to (PRIVATE_REPLY / PUBLIC_REPLY). */
  commentMessageId?: string | null;
  sentBy: "AUTOMATION" | "HUMAN";
  /** HUMAN_AGENT tag: only for messages typed by a person, only if Meta approved it. */
  useHumanAgentTag?: boolean;
}

export type SendResult = { status: "SENT"; messageId: string } | { status: "BLOCKED" | "FAILED"; reason: string };

export const INSTAGRAM_TEXT_MAX_BYTES = 1000;
export const MESSENGER_TEXT_MAX_CHARS = 2000;
const HUMAN_AGENT_WINDOW_MS = 7 * 24 * 3600_000;

export function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, "utf8");
}

/**
 * The only way the panel sends a message or comment reply. Every rule is
 * checked here, for automation and for people, so no path can skip them.
 */
export class MessagingPolicyService {
  constructor(
    private readonly d: {
      inbox: InboxRepository;
      accounts: { findById(workspaceId: string, accountId: string): Promise<SocialAccount | null> };
      capabilities: CapabilityService;
      credentials: ConnectionCredentialService;
      media: MediaService;
      settings: (workspaceId: string) => Promise<AutomationSettings>;
      clientFor: (graphVersion: string, appId: string, appSecret: string) => MetaGraphClient;
      clock: Clock;
    },
  ) {}

  private feature(account: SocialAccount, req: SendRequest): Feature {
    const ig = account.platform === "INSTAGRAM";
    if (req.kind === "PUBLIC_REPLY") return ig ? "IG_COMMENTS" : "PAGE_COMMENTS";
    if (req.kind === "PRIVATE_REPLY") return ig ? (req.sentBy === "AUTOMATION" ? "IG_COMMENT_WEBHOOKS" : "IG_MESSAGES") : "MESSENGER";
    return ig ? "IG_MESSAGES" : "MESSENGER";
  }

  /** Checks without sending: used by the simulator and the inbox UI. */
  async check(req: SendRequest): Promise<{ allowed: true; text: string; contact: Contact; account: SocialAccount; comment: Message | null; disclose: boolean } | { allowed: false; reason: string }> {
    const now = this.d.clock.now();
    const settings = await this.d.settings(req.workspaceId);
    const auto = req.sentBy === "AUTOMATION";
    if (auto && settings.stopped) return { allowed: false, reason: "All automation is stopped (emergency switch)." };

    const account = await this.d.accounts.findById(req.workspaceId, req.accountId);
    if (!account) return { allowed: false, reason: "This account is not connected." };
    try {
      await this.d.capabilities.assertAvailable(req.workspaceId, req.accountId, this.feature(account, req));
    } catch (err) {
      return { allowed: false, reason: isDomainError(err) ? err.publicMessage : "This feature is locked." };
    }

    const contact = await this.d.inbox.findContact(req.workspaceId, req.contactId);
    if (!contact || contact.accountId !== req.accountId) return { allowed: false, reason: "Contact not found." };
    if (auto && contact.optedOut) return { allowed: false, reason: "This person opted out of automated messages." };
    if (auto && contact.automationPausedUntil && contact.automationPausedUntil > now) return { allowed: false, reason: "A person from your team is handling this chat." };

    let comment: Message | null = null;
    if (req.kind === "PRIVATE_REPLY" || req.kind === "PUBLIC_REPLY") {
      comment = req.commentMessageId ? await this.d.inbox.findMessage(req.workspaceId, req.commentMessageId) : null;
      if (!comment || comment.kind !== "COMMENT" || comment.contactId !== contact.id || !comment.externalId) return { allowed: false, reason: "Comment not found." };
      if (req.kind === "PRIVATE_REPLY") {
        if (comment.privateReplySentAt) return { allowed: false, reason: "A private reply was already sent for this comment. Meta allows one." };
        if (now.getTime() - comment.createdAt.getTime() > PRIVATE_REPLY_WINDOW_MS) return { allowed: false, reason: "Private replies are only allowed within 7 days of the comment." };
      }
      if (req.kind === "PUBLIC_REPLY" && auto && comment.publicReplySentAt) return { allowed: false, reason: "This comment already has an automatic reply." };
    } else {
      // Normal messages: no first contact, and only inside the 24-hour window.
      if (!contact.lastInboundAt) return { allowed: false, reason: "This person has not messaged you. Meta does not allow starting a conversation." };
      const since = now.getTime() - contact.lastInboundAt.getTime();
      if (since > MESSAGING_WINDOW_MS) {
        const tagOk = !auto && req.useHumanAgentTag && settings.humanAgentTagApproved && account.platform === "FACEBOOK" && since <= HUMAN_AGENT_WINDOW_MS;
        if (!tagOk) return { allowed: false, reason: "More than 24 hours have passed since this person's last message. You can reply after they write again." };
      }
    }
    if (req.useHumanAgentTag && (auto || !settings.humanAgentTagApproved)) return { allowed: false, reason: "The human agent tag is off. It needs Meta's approval and is only for messages typed by a person." };

    const disclose = auto && req.kind !== "PUBLIC_REPLY" && (!contact.disclosedAt || now.getTime() - contact.disclosedAt.getTime() > settings.disclosureGapHours * 3600_000);
    let text = (req.text ?? "").trim();
    if (req.kind !== "IMAGE") {
      if (!text) return { allowed: false, reason: "The message is empty." };
      if (disclose) text = `${settings.disclosureText}\n\n${text}`;
      if (req.kind !== "PUBLIC_REPLY") {
        if (account.platform === "INSTAGRAM" && utf8Bytes(text) > INSTAGRAM_TEXT_MAX_BYTES) {
          return { allowed: false, reason: `Instagram messages can be at most ${INSTAGRAM_TEXT_MAX_BYTES} bytes (Hindi uses about 3 bytes per letter). This one is ${utf8Bytes(text)}.` };
        }
        if (account.platform === "FACEBOOK" && [...text].length > MESSENGER_TEXT_MAX_CHARS) return { allowed: false, reason: `Messenger messages can be at most ${MESSENGER_TEXT_MAX_CHARS} characters.` };
      }
    }

    if (auto) {
      const sent = await this.d.inbox.countOutboundSince(req.workspaceId, req.accountId, new Date(now.getTime() - 60_000));
      if (sent >= settings.perAccountPerMinute) return { allowed: false, reason: "The per-account automation rate limit was reached. Try again in a minute." };
    }
    return { allowed: true, text, contact, account, comment, disclose };
  }

  async send(req: SendRequest): Promise<SendResult> {
    const checked = await this.check(req);
    if (!checked.allowed) return { status: "BLOCKED", reason: checked.reason };
    const { text, contact, account, comment, disclose } = checked;
    const now = this.d.clock.now();

    // The single private reply is claimed atomically before sending.
    if (req.kind === "PRIVATE_REPLY" && !(await this.d.inbox.claimPrivateReply(req.workspaceId, comment!.id, now))) {
      return { status: "BLOCKED", reason: "A private reply was already sent for this comment. Meta allows one." };
    }

    let externalId = "";
    try {
      const ac = await this.d.credentials.forAccount(req.workspaceId, req.accountId);
      const client = new MessagingClient(this.d.clientFor(ac.connection.graphVersion, ac.creds.appId, ac.creds.appSecret), ac.pageToken);
      const pageId = account.platform === "FACEBOOK" ? account.externalId : (account.linkedPageId ?? account.externalId);
      if (req.kind === "TEXT") externalId = await client.sendText(pageId, contact.scopedUserId, text, { humanAgent: !!req.useHumanAgentTag });
      else if (req.kind === "IMAGE") {
        if (!req.imageMediaId) return { status: "BLOCKED", reason: "Choose an image." };
        const { url } = await this.d.media.publishUrl(req.workspaceId, req.imageMediaId);
        externalId = await client.sendImage(pageId, contact.scopedUserId, url);
      } else if (req.kind === "PRIVATE_REPLY") externalId = await client.privateReply(pageId, comment!.externalId!, text);
      else {
        externalId = await client.publicReply(account.platform, comment!.externalId!, text);
        await this.d.inbox.markPublicReply(req.workspaceId, comment!.id, now);
      }
    } catch (err) {
      if (req.kind === "PRIVATE_REPLY") await this.d.inbox.releasePrivateReply(req.workspaceId, comment!.id);
      const reason = err instanceof MetaApiError ? `${err.info.friendly} ${err.info.fix}` : err instanceof MetaNetworkError ? "Could not reach Meta." : isDomainError(err) ? err.publicMessage : "Sending failed.";
      const conv = await this.d.inbox.upsertConversation(req.workspaceId, { accountId: req.accountId, contactId: contact.id, platform: account.platform, at: now, preview: text, inbound: false });
      await this.d.inbox.insertMessage(req.workspaceId, { accountId: req.accountId, conversationId: conv.id, contactId: contact.id, externalId: null, direction: "OUT", kind: req.kind, body: text, status: "FAILED", sentBy: req.sentBy, error: reason, postId: comment?.postId ?? null, parentId: comment?.externalId ?? null });
      return { status: "FAILED", reason };
    }

    const conv = await this.d.inbox.upsertConversation(req.workspaceId, { accountId: req.accountId, contactId: contact.id, platform: account.platform, at: now, preview: req.kind === "IMAGE" ? "[image]" : text, inbound: false });
    const message = await this.d.inbox.insertMessage(req.workspaceId, {
      accountId: req.accountId,
      conversationId: conv.id,
      contactId: contact.id,
      externalId: externalId || null,
      direction: "OUT",
      kind: req.kind,
      body: req.kind === "IMAGE" ? "[image]" : text,
      status: "SENT",
      sentBy: req.sentBy,
      postId: comment?.postId ?? null,
      parentId: comment?.externalId ?? null,
    });
    const settings = await this.d.settings(req.workspaceId);
    await this.d.inbox.updateContact(req.workspaceId, contact.id, {
      lastOutboundAt: now,
      ...(disclose ? { disclosedAt: now } : {}),
      // A person replied: automation waits for this contact.
      ...(req.sentBy === "HUMAN" && req.kind !== "PUBLIC_REPLY" ? { automationPausedUntil: new Date(now.getTime() + settings.humanPauseHours * 3600_000) } : {}),
    });
    return { status: "SENT", messageId: message?.id ?? "" };
  }
}
