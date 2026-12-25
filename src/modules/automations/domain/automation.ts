import type { Platform } from "@/modules/connections/domain/features";
import { normalizeText } from "@/modules/inbox/domain/inbox";
import { localToUtc, utcToLocalInput } from "@/shared/time";

export const TRIGGER_TYPES = ["MESSAGE_KEYWORD", "ANY_MESSAGE", "FIRST_MESSAGE", "COMMENT_KEYWORD"] as const;
export type TriggerType = (typeof TRIGGER_TYPES)[number];
export const MATCH_MODES = ["EXACT", "CONTAINS", "ANY"] as const;
export type MatchMode = (typeof MATCH_MODES)[number];
export const ACTION_TYPES = ["SEND_TEXT", "SEND_IMAGE", "PUBLIC_REPLY", "PRIVATE_REPLY", "AI_REPLY", "ADD_TAG", "HANDOVER", "NOTIFY_TEAM"] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export interface Trigger {
  type: TriggerType;
  keywords: string[];
  /** EXACT: the whole message is one keyword. CONTAINS: every keyword appears. ANY: at least one keyword appears. */
  match: MatchMode;
  /** Comment triggers: only these posts (empty = all posts). */
  postIds: string[];
}

export interface Conditions {
  /** In the workspace time zone; null = any time. */
  workingHours: { days: number[]; start: string; end: string } | null;
  oncePerContact: boolean;
}

export interface Action {
  type: ActionType;
  text?: string | null;
  mediaId?: string | null;
  tag?: string | null;
}

export interface AutomationRule {
  id: string;
  workspaceId: string;
  accountId: string;
  name: string;
  trigger: Trigger;
  conditions: Conditions;
  actions: Action[];
  enabled: boolean;
  priority: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AutomationSettings {
  workspaceId: string;
  /** Emergency "Stop all automation" switch. */
  stopped: boolean;
  optOutWords: string[];
  humanPauseHours: number;
  disclosureText: string;
  disclosureGapHours: number;
  perAccountPerMinute: number;
  /** Meta approval for the HUMAN_AGENT tag: only ever for messages typed by a person. */
  humanAgentTagApproved: boolean;
  knowledgeBase: string;
}

export function defaultAutomationSettings(workspaceId: string): AutomationSettings {
  return {
    workspaceId,
    stopped: false,
    optOutWords: [],
    humanPauseHours: 12,
    disclosureText: "This is an automated reply. Type STOP to stop automated messages.",
    disclosureGapHours: 24,
    perAccountPerMinute: 20,
    humanAgentTagApproved: false,
    knowledgeBase: "",
  };
}

/** What the engine knows about an incoming message or comment. */
export interface EventContext {
  kind: "message" | "comment";
  platform: Platform;
  text: string;
  postId: string | null;
  isFirstMessage: boolean;
  at: Date;
  timezone: string;
}

export interface MatchResult {
  matched: boolean;
  reason: string;
}

export function keywordMatch(text: string, keywords: string[], mode: MatchMode): boolean {
  const t = normalizeText(text);
  const keys = keywords.map(normalizeText).filter(Boolean);
  if (!keys.length) return false;
  if (mode === "EXACT") return keys.some((k) => t === k || t.replace(/[.!?।]+$/u, "") === k);
  if (mode === "CONTAINS") return keys.every((k) => t.includes(k));
  return keys.some((k) => t.includes(k));
}

export function withinWorkingHours(at: Date, timezone: string, wh: NonNullable<Conditions["workingHours"]>): boolean {
  const local = utcToLocalInput(at, timezone);
  const day = (new Date(`${local.slice(0, 10)}T00:00:00Z`).getUTCDay() + 6) % 7;
  if (!wh.days.includes(day)) return false;
  const start = localToUtc(`${local.slice(0, 10)}T${wh.start}`, timezone);
  const end = localToUtc(`${local.slice(0, 10)}T${wh.end}`, timezone);
  if (!start || !end) return false;
  return at >= start && at < end;
}

/** Pure check of one rule against one event (used by the engine and the simulator). */
export function matchRule(rule: Pick<AutomationRule, "trigger" | "conditions" | "enabled">, ctx: EventContext): MatchResult {
  if (!rule.enabled) return { matched: false, reason: "The rule is turned off." };
  const t = rule.trigger;
  if (t.type === "COMMENT_KEYWORD") {
    if (ctx.kind !== "comment") return { matched: false, reason: "This rule is for comments." };
    if (t.postIds.length && (!ctx.postId || !t.postIds.includes(ctx.postId))) return { matched: false, reason: "The comment is on a post this rule does not watch." };
    if (!keywordMatch(ctx.text, t.keywords, t.match)) return { matched: false, reason: "No keyword matched." };
  } else {
    if (ctx.kind !== "message") return { matched: false, reason: "This rule is for messages." };
    if (t.type === "FIRST_MESSAGE" && !ctx.isFirstMessage) return { matched: false, reason: "Not the person's first message." };
    if (t.type === "MESSAGE_KEYWORD" && !keywordMatch(ctx.text, t.keywords, t.match)) return { matched: false, reason: "No keyword matched." };
  }
  if (rule.conditions.workingHours && !withinWorkingHours(ctx.at, ctx.timezone, rule.conditions.workingHours)) {
    return { matched: false, reason: "Outside the rule's working hours." };
  }
  return { matched: true, reason: "Matched." };
}

/** Rules that could fire for the same input as `rule`: shown as conflict warnings. */
export function findConflicts(rule: Pick<AutomationRule, "id" | "accountId" | "trigger" | "enabled">, others: AutomationRule[]): AutomationRule[] {
  const messageTypes: TriggerType[] = ["MESSAGE_KEYWORD", "ANY_MESSAGE", "FIRST_MESSAGE"];
  const same = (a: TriggerType, b: TriggerType) => (a === "COMMENT_KEYWORD") === (b === "COMMENT_KEYWORD") && (messageTypes.includes(a) || a === b);
  return others.filter((o) => {
    if (o.id === rule.id || !o.enabled || o.accountId !== rule.accountId || !same(o.trigger.type, rule.trigger.type)) return false;
    if (o.trigger.type === "ANY_MESSAGE" || rule.trigger.type === "ANY_MESSAGE") return true;
    if (o.trigger.type === "FIRST_MESSAGE" || rule.trigger.type === "FIRST_MESSAGE") return true;
    const a = o.trigger.keywords.map(normalizeText);
    const b = rule.trigger.keywords.map(normalizeText);
    return a.some((x) => b.some((y) => x.includes(y) || y.includes(x)));
  });
}

export interface SimulationResult {
  matched: boolean;
  reason: string;
  /** What would be sent, with the automated-chat notice when it applies. Nothing is sent. */
  actions: Array<{ type: string; preview: string; notes: string[] }>;
  conflicts: Array<{ id: string; name: string }>;
}
