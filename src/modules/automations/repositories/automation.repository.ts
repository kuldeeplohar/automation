import type { TxOptions } from "@/shared/db/unit-of-work";
import type { AutomationRule, AutomationSettings } from "../domain/automation";

export type RuleInput = Omit<AutomationRule, "id" | "workspaceId" | "createdAt" | "updatedAt">;

export interface AutomationRun {
  id: string;
  automationId: string;
  eventId: string;
  contactId: string | null;
  result: "FIRED" | "SKIPPED" | "FAILED";
  reason: string;
  actions: Array<{ type: string; ok: boolean; detail: string }>;
  createdAt: Date;
}

export interface AutomationRepository {
  create(workspaceId: string, input: RuleInput): Promise<AutomationRule>;
  update(workspaceId: string, ruleId: string, input: RuleInput): Promise<AutomationRule | null>;
  findById(workspaceId: string, ruleId: string): Promise<AutomationRule | null>;
  list(workspaceId: string, filter?: { accountId?: string; enabledOnly?: boolean }): Promise<AutomationRule[]>;
  count(workspaceId: string): Promise<number>;
  delete(workspaceId: string, ruleId: string): Promise<boolean>;
  /** Records the outcome once per (rule, event); false if it was already recorded. */
  recordRun(workspaceId: string, run: Omit<AutomationRun, "id" | "createdAt">): Promise<boolean>;
  hasFiredForContact(workspaceId: string, ruleId: string, contactId: string): Promise<boolean>;
  listRuns(workspaceId: string, filter: { automationId?: string }, limit: number): Promise<AutomationRun[]>;
  getSettings(workspaceId: string): Promise<AutomationSettings | null>;
  saveSettings(workspaceId: string, patch: Partial<Omit<AutomationSettings, "workspaceId">>): Promise<AutomationSettings>;
  deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void>;
}
