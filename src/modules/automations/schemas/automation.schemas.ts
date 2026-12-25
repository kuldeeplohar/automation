import { z } from "zod";
import { ACTION_TYPES, MATCH_MODES, TRIGGER_TYPES } from "../domain/automation";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id.");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 09:00.");

export const actionSchema = z
  .strictObject({
    type: z.enum(ACTION_TYPES),
    text: z.string().trim().max(2000).nullable().optional(),
    mediaId: objectId.nullable().optional(),
    tag: z.string().trim().max(40).nullable().optional(),
  })
  .superRefine((a, ctx) => {
    if (["SEND_TEXT", "PUBLIC_REPLY", "PRIVATE_REPLY"].includes(a.type) && !a.text) ctx.addIssue({ code: "custom", path: ["text"], message: "Write the message." });
    if (a.type === "SEND_IMAGE" && !a.mediaId) ctx.addIssue({ code: "custom", path: ["mediaId"], message: "Choose an image." });
    if (a.type === "ADD_TAG" && !a.tag) ctx.addIssue({ code: "custom", path: ["tag"], message: "Name the tag." });
  });

export const ruleSchema = z
  .strictObject({
    ruleId: objectId.nullable().optional(),
    accountId: objectId,
    name: z.string().trim().min(1, "Name the rule.").max(80),
    trigger: z.strictObject({
      type: z.enum(TRIGGER_TYPES),
      keywords: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
      match: z.enum(MATCH_MODES).default("ANY"),
      postIds: z.array(z.string().regex(/^[\w-]{1,80}$/)).max(50).default([]),
    }),
    conditions: z.strictObject({
      workingHours: z.strictObject({ days: z.array(z.number().int().min(0).max(6)).min(1), start: time, end: time }).nullable().default(null),
      oncePerContact: z.boolean().default(false),
    }),
    actions: z.array(actionSchema).min(1, "Add at least one action.").max(5),
    enabled: z.boolean().default(true),
    priority: z.number().int().min(0).max(1000).default(100),
  })
  .superRefine((r, ctx) => {
    if ((r.trigger.type === "MESSAGE_KEYWORD" || r.trigger.type === "COMMENT_KEYWORD") && !r.trigger.keywords.length) {
      ctx.addIssue({ code: "custom", path: ["trigger", "keywords"], message: "Add at least one keyword." });
    }
    const comment = r.trigger.type === "COMMENT_KEYWORD";
    for (const [i, a] of r.actions.entries()) {
      if (!comment && (a.type === "PUBLIC_REPLY" || a.type === "PRIVATE_REPLY")) ctx.addIssue({ code: "custom", path: ["actions", i, "type"], message: "Comment replies only work with comment triggers." });
      if (comment && (a.type === "SEND_TEXT" || a.type === "SEND_IMAGE" || a.type === "AI_REPLY")) {
        ctx.addIssue({ code: "custom", path: ["actions", i, "type"], message: "To message someone who commented, use a private reply." });
      }
    }
    if (r.conditions.workingHours && r.conditions.workingHours.start >= r.conditions.workingHours.end) {
      ctx.addIssue({ code: "custom", path: ["conditions", "workingHours", "end"], message: "End must be after start." });
    }
  });
export type RuleInput = z.input<typeof ruleSchema>;

export const settingsSchema = z.strictObject({
  optOutWords: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  humanPauseHours: z.number().int().min(1).max(168),
  disclosureText: z.string().trim().min(10, "Say that the chat is automated.").max(300),
  disclosureGapHours: z.number().int().min(1).max(720),
  perAccountPerMinute: z.number().int().min(1).max(60),
  humanAgentTagApproved: z.boolean(),
  knowledgeBase: z.string().max(10_000).default(""),
});

export const simulateSchema = z.strictObject({
  rule: ruleSchema,
  kind: z.enum(["message", "comment"]),
  text: z.string().max(2000),
  postId: z.string().max(80).nullable().optional(),
  isFirstMessage: z.boolean().default(false),
  /** Local time to simulate ("2026-12-24T10:30"); defaults to now. */
  atLocal: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).nullable().optional(),
});
