import type { AuditService } from "@/modules/audit/services/audit.service";
import type { Actor } from "@/modules/auth/domain/actor";
import type { SocialAccountRepository } from "@/modules/connections/repositories/social-account.repository";
import { utf8Bytes, INSTAGRAM_TEXT_MAX_BYTES, MESSENGER_TEXT_MAX_CHARS } from "@/modules/inbox/services/messaging-policy.service";
import type { PlanRepository } from "@/modules/plans/repositories/plan.repository";
import type { WorkspaceRepository } from "@/modules/users/repositories/workspace.repository";
import type { Clock } from "@/shared/clock";
import { NotFoundError, QuotaExceededError, ValidationError } from "@/shared/errors";
import { localToUtc } from "@/shared/time";
import { parseInput } from "@/shared/validation/zod";
import { defaultAutomationSettings, findConflicts, matchRule, type AutomationRule, type AutomationSettings, type SimulationResult } from "../domain/automation";

export type { SimulationResult };
import type { AutomationRepository, AutomationRun } from "../repositories/automation.repository";
import { ruleSchema, settingsSchema, simulateSchema } from "../schemas/automation.schemas";


export class AutomationService {
  constructor(
    private readonly d: {
      rules: AutomationRepository;
      accounts: SocialAccountRepository;
      plans: PlanRepository;
      workspaces: WorkspaceRepository;
      audit: AuditService;
      clock: Clock;
    },
  ) {}

  async settings(workspaceId: string): Promise<AutomationSettings> {
    return (await this.d.rules.getSettings(workspaceId)) ?? defaultAutomationSettings(workspaceId);
  }

  async getSettings(actor: Actor): Promise<AutomationSettings> {
    return this.settings(actor.workspaceId);
  }

  async saveSettings(actor: Actor, input: unknown): Promise<AutomationSettings> {
    const data = parseInput(settingsSchema, input);
    const saved = await this.d.rules.saveSettings(actor.workspaceId, data);
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "automation.settings_saved", ip: actor.ip, metadata: { humanAgentTagApproved: data.humanAgentTagApproved } });
    return saved;
  }

  /** The emergency switch: stops every automated send immediately. */
  async setStopped(actor: Actor, stopped: boolean): Promise<AutomationSettings> {
    const saved = await this.d.rules.saveSettings(actor.workspaceId, { stopped: stopped === true });
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: stopped ? "automation.stopped_all" : "automation.resumed_all", ip: actor.ip });
    return saved;
  }

  async list(actor: Actor): Promise<AutomationRule[]> {
    return this.d.rules.list(actor.workspaceId);
  }

  async save(actor: Actor, input: unknown): Promise<{ rule: AutomationRule; conflicts: Array<{ id: string; name: string }> }> {
    const data = parseInput(ruleSchema, input);
    const account = await this.d.accounts.findById(actor.workspaceId, data.accountId);
    if (!account || account.status === "REMOVED") throw new ValidationError("Choose a connected account.", { accountId: ["Choose a connected account."] });
    if (data.trigger.type === "COMMENT_KEYWORD" && account.platform === "INSTAGRAM" && account.capabilities.IG_COMMENT_WEBHOOKS?.state !== "AVAILABLE") {
      // Rules can be prepared, but stay off until Meta access is in place.
      data.enabled = false;
    }
    const record = { accountId: data.accountId, name: data.name, trigger: data.trigger, conditions: data.conditions, actions: data.actions, enabled: data.enabled, priority: data.priority };
    let rule: AutomationRule | null;
    if (data.ruleId) {
      rule = await this.d.rules.update(actor.workspaceId, data.ruleId, record);
      if (!rule) throw new NotFoundError("Rule not found.");
    } else {
      const ws = await this.d.workspaces.findForOwner(actor.workspaceId, actor.userId);
      const plan = ws ? await this.d.plans.findById(ws.planId) : null;
      const limit = plan?.limits.automations ?? null;
      if (limit !== null && (await this.d.rules.count(actor.workspaceId)) >= limit) throw new QuotaExceededError(`Your plan allows ${limit} automation rule(s).`);
      rule = await this.d.rules.create(actor.workspaceId, record);
    }
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "automation.saved", target: { type: "automation", id: rule.id }, ip: actor.ip });
    const conflicts = findConflicts(rule, await this.d.rules.list(actor.workspaceId)).map((r) => ({ id: r.id, name: r.name }));
    return { rule, conflicts };
  }

  async delete(actor: Actor, ruleId: string): Promise<void> {
    if (!(await this.d.rules.delete(actor.workspaceId, String(ruleId)))) throw new NotFoundError("Rule not found.");
    await this.d.audit.record({ actorId: actor.userId, workspaceId: actor.workspaceId, action: "automation.deleted", target: { type: "automation", id: String(ruleId) }, ip: actor.ip });
  }

  async runs(actor: Actor, automationId?: string): Promise<AutomationRun[]> {
    return this.d.rules.listRuns(actor.workspaceId, { automationId }, 100);
  }

  /** "Test this rule": shows what would happen for a sample message. Sends nothing. */
  async simulate(actor: Actor, input: unknown): Promise<SimulationResult> {
    const data = parseInput(simulateSchema, input);
    const account = await this.d.accounts.findById(actor.workspaceId, data.rule.accountId);
    if (!account) throw new ValidationError("Choose a connected account.");
    const ws = await this.d.workspaces.findForOwner(actor.workspaceId, actor.userId);
    const tz = ws?.timezone ?? "Asia/Kolkata";
    const at = data.atLocal ? (localToUtc(data.atLocal, tz) ?? this.d.clock.now()) : this.d.clock.now();
    const settings = await this.settings(actor.workspaceId);
    const rule = { ...data.rule, enabled: true } as Pick<AutomationRule, "trigger" | "conditions" | "enabled">;
    const m = matchRule(rule, { kind: data.kind, platform: account.platform, text: data.text, postId: data.postId ?? null, isFirstMessage: data.isFirstMessage, at, timezone: tz });

    const actions = data.rule.actions.map((a) => {
      const notes: string[] = [];
      let preview = a.text ?? "";
      if (a.type === "SEND_TEXT" || a.type === "PRIVATE_REPLY") {
        preview = `${settings.disclosureText}\n\n${preview}`;
        notes.push("The automated-chat notice is added at the start of a conversation and after a long gap.");
        if (account.platform === "INSTAGRAM" && utf8Bytes(preview) > INSTAGRAM_TEXT_MAX_BYTES) notes.push(`Too long for Instagram: ${utf8Bytes(preview)} of ${INSTAGRAM_TEXT_MAX_BYTES} bytes.`);
        if (account.platform === "FACEBOOK" && [...preview].length > MESSENGER_TEXT_MAX_CHARS) notes.push(`Too long for Messenger: ${[...preview].length} of ${MESSENGER_TEXT_MAX_CHARS} characters.`);
      }
      if (a.type === "SEND_TEXT" || a.type === "SEND_IMAGE" || a.type === "AI_REPLY") notes.push("Only sent within 24 hours of the person's last message.");
      if (a.type === "PRIVATE_REPLY") notes.push("Sent once per comment, within 7 days of it.");
      if (a.type === "AI_REPLY") {
        preview = "(AI answer from your knowledge base)";
        notes.push("If the answer is not in the knowledge base, the chat goes to a person instead.");
      }
      if (settings.stopped) notes.push("All automation is currently stopped.");
      return { type: a.type, preview, notes };
    });
    const others = await this.d.rules.list(actor.workspaceId);
    const conflicts = findConflicts({ id: data.rule.ruleId ?? "", accountId: data.rule.accountId, trigger: data.rule.trigger, enabled: true } as AutomationRule, others).map((r) => ({ id: r.id, name: r.name }));
    return { matched: m.matched, reason: m.reason, actions: m.matched ? actions : [], conflicts };
  }
}
