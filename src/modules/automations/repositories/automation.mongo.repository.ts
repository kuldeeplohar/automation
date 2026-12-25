import { mongo } from "mongoose";
import { mustObjectId, toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import { defaultAutomationSettings, type AutomationRule, type AutomationSettings } from "../domain/automation";
import { AutomationSettingsModel, RuleModel, RunModel, type RuleDoc, type RunDoc, type SettingsDoc } from "./automation.model";
import type { AutomationRepository, AutomationRun, RuleInput } from "./automation.repository";

const toRule = (d: RuleDoc): AutomationRule => ({
  id: d._id.toHexString(),
  workspaceId: d.workspaceId.toHexString(),
  accountId: d.accountId.toHexString(),
  name: d.name,
  trigger: d.trigger,
  conditions: d.conditions,
  actions: d.actions,
  enabled: d.enabled,
  priority: d.priority,
  createdAt: d.createdAt,
  updatedAt: d.updatedAt,
});

const toRun = (d: RunDoc): AutomationRun => ({
  id: d._id.toHexString(),
  automationId: d.automationId.toHexString(),
  eventId: d.eventId,
  contactId: d.contactId ? d.contactId.toHexString() : null,
  result: d.result,
  reason: d.reason,
  actions: d.actions ?? [],
  createdAt: d.createdAt,
});

const toSettings = (d: SettingsDoc): AutomationSettings => ({
  ...defaultAutomationSettings(d.workspaceId.toHexString()),
  stopped: d.stopped,
  optOutWords: d.optOutWords ?? [],
  humanPauseHours: d.humanPauseHours,
  disclosureText: d.disclosureText,
  disclosureGapHours: d.disclosureGapHours,
  perAccountPerMinute: d.perAccountPerMinute,
  humanAgentTagApproved: d.humanAgentTagApproved,
  knowledgeBase: d.knowledgeBase ?? "",
});

function scope(workspaceId: string, id: string) {
  const ws = toObjectId(workspaceId);
  const oid = toObjectId(id);
  return ws && oid ? { _id: oid, workspaceId: ws } : null;
}

export class MongoAutomationRepository implements AutomationRepository {
  async create(workspaceId: string, input: RuleInput) {
    return toRule((await RuleModel.create({ ...input, workspaceId: mustObjectId(workspaceId), accountId: mustObjectId(input.accountId) })).toObject());
  }

  async update(workspaceId: string, ruleId: string, input: RuleInput) {
    const filter = scope(workspaceId, ruleId);
    if (!filter) return null;
    const d = await RuleModel.findOneAndUpdate(filter, { $set: { ...input, accountId: mustObjectId(input.accountId) } }, { returnDocument: "after" }).lean<RuleDoc>();
    return d ? toRule(d) : null;
  }

  async findById(workspaceId: string, ruleId: string) {
    const filter = scope(workspaceId, ruleId);
    if (!filter) return null;
    const d = await RuleModel.findOne(filter).lean<RuleDoc>();
    return d ? toRule(d) : null;
  }

  async list(workspaceId: string, filter: { accountId?: string; enabledOnly?: boolean } = {}) {
    const ws = toObjectId(workspaceId);
    if (!ws) return [];
    const q: Record<string, unknown> = { workspaceId: ws };
    if (filter.accountId) q.accountId = toObjectId(filter.accountId);
    if (filter.enabledOnly) q.enabled = true;
    return (await RuleModel.find(q).sort({ priority: 1, createdAt: 1 }).limit(500).lean<RuleDoc[]>()).map(toRule);
  }

  count(workspaceId: string) {
    const ws = toObjectId(workspaceId);
    return ws ? RuleModel.countDocuments({ workspaceId: ws }) : Promise.resolve(0);
  }

  async delete(workspaceId: string, ruleId: string) {
    const filter = scope(workspaceId, ruleId);
    if (!filter) return false;
    return (await RuleModel.deleteOne(filter)).deletedCount === 1;
  }

  async recordRun(workspaceId: string, run: Omit<AutomationRun, "id" | "createdAt">) {
    try {
      await RunModel.create({ ...run, workspaceId: mustObjectId(workspaceId), automationId: mustObjectId(run.automationId), contactId: toObjectId(run.contactId) });
      return true;
    } catch (err) {
      if (err instanceof mongo.MongoServerError && err.code === 11000) return false;
      throw err;
    }
  }

  async hasFiredForContact(workspaceId: string, ruleId: string, contactId: string) {
    const ws = toObjectId(workspaceId);
    const r = toObjectId(ruleId);
    const c = toObjectId(contactId);
    if (!ws || !r || !c) return false;
    return (await RunModel.exists({ workspaceId: ws, automationId: r, contactId: c, result: "FIRED" })) !== null;
  }

  async listRuns(workspaceId: string, filter: { automationId?: string }, limit: number) {
    const ws = toObjectId(workspaceId);
    if (!ws) return [];
    const q: Record<string, unknown> = { workspaceId: ws };
    if (filter.automationId) q.automationId = toObjectId(filter.automationId);
    return (await RunModel.find(q).sort({ createdAt: -1 }).limit(Math.min(limit, 200)).lean<RunDoc[]>()).map(toRun);
  }

  async getSettings(workspaceId: string) {
    const ws = toObjectId(workspaceId);
    if (!ws) return null;
    const d = await AutomationSettingsModel.findOne({ workspaceId: ws }).lean<SettingsDoc>();
    return d ? toSettings(d) : null;
  }

  async saveSettings(workspaceId: string, patch: Partial<Omit<AutomationSettings, "workspaceId">>) {
    const defaults = defaultAutomationSettings(workspaceId);
    const { workspaceId: _w, ...insert } = defaults;
    for (const k of Object.keys(patch)) delete (insert as Record<string, unknown>)[k];
    const d = await AutomationSettingsModel.findOneAndUpdate({ workspaceId: mustObjectId(workspaceId) }, { $set: patch, $setOnInsert: insert }, { upsert: true, returnDocument: "after" }).lean<SettingsDoc>();
    return toSettings(d!);
  }

  async deleteForWorkspace(workspaceId: string, opts?: TxOptions) {
    const ws = toObjectId(workspaceId);
    if (!ws) return;
    await RuleModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
    await RunModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
    await AutomationSettingsModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
  }
}
