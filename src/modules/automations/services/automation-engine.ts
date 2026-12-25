import type { AiService } from "@/modules/ai/services/ai.service";
import type { Actor } from "@/modules/auth/domain/actor";
import type { SocialAccount } from "@/modules/connections/domain/connection";
import type { Contact, Message } from "@/modules/inbox/domain/inbox";
import type { InboxRepository } from "@/modules/inbox/repositories/inbox.repository";
import type { MessagingPolicyService, SendResult } from "@/modules/inbox/services/messaging-policy.service";
import type { NotificationService } from "@/modules/notifications/services/notification.service";
import type { Clock } from "@/shared/clock";
import { isDomainError } from "@/shared/errors";
import { logger } from "@/shared/logger";
import { matchRule, type Action, type AutomationRule, type AutomationSettings, type EventContext } from "../domain/automation";
import type { AutomationRepository } from "../repositories/automation.repository";

export interface EngineInput {
  workspaceId: string;
  ownerId: string;
  timezone: string;
  account: SocialAccount;
  contact: Contact;
  message: Message;
  eventId: string;
  isFirstMessage: boolean;
  settings: AutomationSettings;
}

export interface EngineResult {
  fired: string | null;
  runs: Array<{ ruleId: string; result: "FIRED" | "SKIPPED" | "FAILED"; reason: string }>;
}

/**
 * Runs a workspace's rules for one incoming message or comment. Rules are
 * checked in priority order; the first that matches fires. Every rule gets a
 * run record saying why it did or did not fire.
 */
export class AutomationEngine {
  constructor(
    private readonly d: {
      rules: AutomationRepository;
      inbox: InboxRepository;
      policy: MessagingPolicyService;
      ai: AiService;
      notifications: NotificationService;
      clock: Clock;
      flags?: { assertEnabled(flag: "publishing" | "aiStudio" | "autopilot" | "automations"): Promise<void>; isEnabled(flag: "publishing" | "aiStudio" | "autopilot" | "automations"): Promise<boolean> };
    },
  ) {}

  async handle(input: EngineInput): Promise<EngineResult> {
    const result: EngineResult = { fired: null, runs: [] };
    if (input.settings.stopped) return result;
    if (this.d.flags && !(await this.d.flags.isEnabled("automations"))) return result;
    const rules = await this.d.rules.list(input.workspaceId, { accountId: input.account.id, enabledOnly: true });
    const ctx: EventContext = {
      kind: input.message.kind === "COMMENT" ? "comment" : "message",
      platform: input.account.platform,
      text: input.message.body,
      postId: input.message.postId,
      isFirstMessage: input.isFirstMessage,
      at: input.message.createdAt,
      timezone: input.timezone,
    };

    for (const rule of rules) {
      let outcome: { result: "FIRED" | "SKIPPED" | "FAILED"; reason: string; actions: Array<{ type: string; ok: boolean; detail: string }> };
      const m = matchRule(rule, ctx);
      if (result.fired) outcome = { result: "SKIPPED", reason: m.matched ? "A rule with higher priority already handled this." : m.reason, actions: [] };
      else if (!m.matched) outcome = { result: "SKIPPED", reason: m.reason, actions: [] };
      else if (rule.conditions.oncePerContact && (await this.d.rules.hasFiredForContact(input.workspaceId, rule.id, input.contact.id))) {
        outcome = { result: "SKIPPED", reason: "Already fired once for this person.", actions: [] };
      } else {
        const actions = await this.execute(rule, input);
        const anyOk = actions.some((a) => a.ok);
        outcome = { result: anyOk ? "FIRED" : "FAILED", reason: anyOk ? "Matched and ran." : actions.map((a) => a.detail).join(" ") || "No action could run.", actions };
        result.fired = rule.id;
      }
      // Once per (rule, event): a retried webhook job never runs actions twice.
      const fresh = await this.d.rules.recordRun(input.workspaceId, { automationId: rule.id, eventId: input.eventId, contactId: input.contact.id, ...outcome });
      if (!fresh && outcome.result !== "SKIPPED") logger.warn({ ruleId: rule.id }, "Automation run already recorded for this event");
      result.runs.push({ ruleId: rule.id, result: outcome.result, reason: outcome.reason });
    }
    return result;
  }

  private async execute(rule: AutomationRule, input: EngineInput): Promise<Array<{ type: string; ok: boolean; detail: string }>> {
    const out: Array<{ type: string; ok: boolean; detail: string }> = [];
    const base = { workspaceId: input.workspaceId, accountId: input.account.id, contactId: input.contact.id, sentBy: "AUTOMATION" as const };
    const report = (a: Action, r: SendResult) => out.push({ type: a.type, ok: r.status === "SENT", detail: r.status === "SENT" ? "Sent." : r.reason });

    for (const action of rule.actions) {
      try {
        switch (action.type) {
          case "SEND_TEXT":
            report(action, await this.d.policy.send({ ...base, kind: "TEXT", text: action.text }));
            break;
          case "SEND_IMAGE":
            report(action, await this.d.policy.send({ ...base, kind: "IMAGE", imageMediaId: action.mediaId }));
            break;
          case "PUBLIC_REPLY":
            report(action, await this.d.policy.send({ ...base, kind: "PUBLIC_REPLY", text: action.text, commentMessageId: input.message.id }));
            break;
          case "PRIVATE_REPLY":
            report(action, await this.d.policy.send({ ...base, kind: "PRIVATE_REPLY", text: action.text, commentMessageId: input.message.id }));
            break;
          case "AI_REPLY": {
            const actor: Actor = { userId: input.ownerId, role: "USER", sessionId: "automation", workspaceId: input.workspaceId, ip: "worker", requestId: `automation-${input.eventId}` };
            const reply = await this.d.ai.customerReply(actor, { message: input.message.body, knowledgeBase: input.settings.knowledgeBase, platform: input.account.platform });
            if (!reply.confident) {
              await this.handover(input, "The AI was not sure how to answer.");
              out.push({ type: action.type, ok: true, detail: "Not sure: handed over to a person." });
              break;
            }
            report(action, await this.d.policy.send({ ...base, kind: "TEXT", text: reply.reply }));
            break;
          }
          case "ADD_TAG": {
            const tags = [...new Set([...input.contact.tags, action.tag!.trim()])].slice(0, 30);
            await this.d.inbox.updateContact(input.workspaceId, input.contact.id, { tags });
            out.push({ type: action.type, ok: true, detail: `Tagged "${action.tag}".` });
            break;
          }
          case "HANDOVER":
            await this.handover(input, `Rule "${rule.name}" asked for a person.`);
            out.push({ type: action.type, ok: true, detail: "Handed over to a person." });
            break;
          case "NOTIFY_TEAM":
            await this.d.notifications.notify({
              workspaceId: input.workspaceId,
              type: "SYSTEM",
              title: `Automation: ${rule.name}`,
              body: action.text?.trim() || "A rule asked to notify the team about a new message.",
              link: `/app/inbox?conversation=${input.message.conversationId}`,
            });
            out.push({ type: action.type, ok: true, detail: "Team notified." });
            break;
        }
      } catch (err) {
        out.push({ type: action.type, ok: false, detail: isDomainError(err) ? err.publicMessage : "This action failed." });
      }
    }
    return out;
  }

  private async handover(input: EngineInput, why: string): Promise<void> {
    const until = new Date(this.d.clock.now().getTime() + input.settings.humanPauseHours * 3600_000);
    await this.d.inbox.updateContact(input.workspaceId, input.contact.id, { automationPausedUntil: until });
    await this.d.notifications.notify({
      workspaceId: input.workspaceId,
      type: "SYSTEM",
      title: "A chat needs a person",
      body: why,
      link: `/app/inbox?conversation=${input.message.conversationId}`,
    });
  }
}
