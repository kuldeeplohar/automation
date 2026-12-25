import mongoose, { Schema, type Model, type Types } from "mongoose";
import type { Action, AutomationSettings, Conditions, Trigger } from "../domain/automation";

export interface RuleDoc {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  accountId: Types.ObjectId;
  name: string;
  trigger: Trigger;
  conditions: Conditions;
  actions: Action[];
  enabled: boolean;
  priority: number;
  createdAt: Date;
  updatedAt: Date;
}

const ruleSchema = new Schema<RuleDoc>(
  {
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    accountId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, maxlength: 80 },
    trigger: { type: Schema.Types.Mixed, required: true },
    conditions: { type: Schema.Types.Mixed, required: true },
    actions: { type: Schema.Types.Mixed, required: true },
    enabled: { type: Boolean, default: true },
    priority: { type: Number, default: 100 },
  },
  { collection: "automations", timestamps: true, versionKey: false, minimize: false },
);
ruleSchema.index({ workspaceId: 1, accountId: 1, enabled: 1, priority: 1 });

export interface RunDoc {
  _id: Types.ObjectId;
  automationId: Types.ObjectId;
  workspaceId: Types.ObjectId;
  eventId: string;
  contactId: Types.ObjectId | null;
  result: "FIRED" | "SKIPPED" | "FAILED";
  reason: string;
  actions: Array<{ type: string; ok: boolean; detail: string }>;
  createdAt: Date;
}

const runSchema = new Schema<RunDoc>(
  {
    automationId: { type: Schema.Types.ObjectId, required: true },
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    eventId: { type: String, required: true },
    contactId: { type: Schema.Types.ObjectId, default: null },
    result: { type: String, enum: ["FIRED", "SKIPPED", "FAILED"], required: true },
    reason: { type: String, required: true },
    actions: { type: Schema.Types.Mixed, default: () => [] },
  },
  { collection: "automationRuns", timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
runSchema.index({ automationId: 1, eventId: 1 }, { unique: true });
runSchema.index({ workspaceId: 1, createdAt: -1 });
runSchema.index({ automationId: 1, contactId: 1, result: 1 });
runSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 3600 });

export type SettingsDoc = Omit<AutomationSettings, "workspaceId"> & { _id: Types.ObjectId; workspaceId: Types.ObjectId };

const settingsSchema = new Schema<SettingsDoc>(
  {
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    stopped: { type: Boolean, default: false },
    optOutWords: { type: [String], default: [] },
    humanPauseHours: { type: Number, default: 12 },
    disclosureText: { type: String, required: true },
    disclosureGapHours: { type: Number, default: 24 },
    perAccountPerMinute: { type: Number, default: 20 },
    humanAgentTagApproved: { type: Boolean, default: false },
    knowledgeBase: { type: String, default: "" },
  },
  { collection: "automationSettings", versionKey: false },
);
settingsSchema.index({ workspaceId: 1 }, { unique: true });

export const RuleModel: Model<RuleDoc> = (mongoose.models.Automation as Model<RuleDoc> | undefined) ?? mongoose.model<RuleDoc>("Automation", ruleSchema);
export const RunModel: Model<RunDoc> = (mongoose.models.AutomationRun as Model<RunDoc> | undefined) ?? mongoose.model<RunDoc>("AutomationRun", runSchema);
export const AutomationSettingsModel: Model<SettingsDoc> =
  (mongoose.models.AutomationSettings as Model<SettingsDoc> | undefined) ?? mongoose.model<SettingsDoc>("AutomationSettings", settingsSchema);
