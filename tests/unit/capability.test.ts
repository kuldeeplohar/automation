import { describe, expect, it } from "vitest";
import { evaluateCapability, markTestFailed, markVerified } from "@/modules/connections/domain/capability";
import { pageWebhookFields, requiredPageTasks, requiredScopes } from "@/modules/connections/domain/features";

const now = new Date("2026-12-23T00:00:00Z");
const all = ["pages_manage_posts", "instagram_content_publish", "instagram_manage_insights", "pages_manage_engagement", "pages_read_user_content", "instagram_manage_comments", "pages_messaging", "pages_manage_metadata", "instagram_manage_messages"];
const tasks = ["CREATE_CONTENT", "MODERATE", "MESSAGING", "ANALYZE"];

describe("capability engine", () => {
  it("publishing and insights are AVAILABLE after validation", () => {
    for (const f of ["PAGE_PUBLISH", "IG_PUBLISH", "INSIGHTS"] as const) {
      expect(evaluateCapability(f, { grantedScopes: all, pageTasks: tasks, now }).state).toBe("AVAILABLE");
    }
  });

  it("comments and messaging start UNVERIFIED even with every scope granted", () => {
    for (const f of ["PAGE_COMMENTS", "IG_COMMENTS", "MESSENGER", "IG_MESSAGES"] as const) {
      expect(evaluateCapability(f, { grantedScopes: all, pageTasks: tasks, now }).state).toBe("UNVERIFIED");
    }
  });

  it("Instagram comment webhooks need Advanced Access, then still need a live test", () => {
    const locked = evaluateCapability("IG_COMMENT_WEBHOOKS", { grantedScopes: all, pageTasks: tasks, now });
    expect(locked.state).toBe("NEEDS_ADVANCED_ACCESS");
    const declared = evaluateCapability("IG_COMMENT_WEBHOOKS", { grantedScopes: all, pageTasks: tasks, now, previous: { ...locked, advancedAccessDeclaredAt: now } });
    expect(declared.state).toBe("UNVERIFIED");
    expect(markVerified(declared, now).state).toBe("AVAILABLE");
  });

  it("a missing scope wins over everything, including a past verification", () => {
    const verified = markVerified(evaluateCapability("PAGE_COMMENTS", { grantedScopes: all, pageTasks: tasks, now }), now);
    const later = evaluateCapability("PAGE_COMMENTS", { grantedScopes: ["pages_manage_engagement"], pageTasks: tasks, now, previous: verified });
    expect(later.state).toBe("MISSING_SCOPE");
    expect(later.reason).toContain("pages_read_user_content");
  });

  it("missing Page tasks block the feature; MANAGE counts as all tasks", () => {
    expect(evaluateCapability("PAGE_PUBLISH", { grantedScopes: all, pageTasks: ["ANALYZE"], now }).state).toBe("BLOCKED");
    expect(evaluateCapability("PAGE_PUBLISH", { grantedScopes: all, pageTasks: ["MANAGE"], now }).state).toBe("AVAILABLE");
  });

  it("markVerified never unlocks a feature that lacks scopes or access", () => {
    const missing = evaluateCapability("MESSENGER", { grantedScopes: [], pageTasks: tasks, now });
    expect(markVerified(missing, now).state).toBe("MISSING_SCOPE");
    const adv = evaluateCapability("IG_COMMENT_WEBHOOKS", { grantedScopes: all, pageTasks: tasks, now });
    expect(markVerified(adv, now).state).toBe("NEEDS_ADVANCED_ACCESS");
  });

  it("a failed live test downgrades or blocks", () => {
    const ok = evaluateCapability("IG_PUBLISH", { grantedScopes: all, pageTasks: tasks, now });
    expect(markTestFailed(ok, now, "x", false).state).toBe("UNVERIFIED");
    expect(markTestFailed(ok, now, "x", true).state).toBe("BLOCKED");
  });

  it("requests only the scopes for enabled features", () => {
    expect(requiredScopes(["PAGE_PUBLISH"])).toEqual(["instagram_basic", "pages_manage_posts", "pages_read_engagement", "pages_show_list"]);
    expect(requiredScopes(["MESSENGER"])).toContain("pages_messaging");
    expect(requiredScopes(["PAGE_PUBLISH"])).not.toContain("business_management");
    expect(requiredPageTasks(["PAGE_PUBLISH", "PAGE_COMMENTS"])).toEqual(["CREATE_CONTENT", "MODERATE"]);
    expect(pageWebhookFields(["PAGE_COMMENTS", "MESSENGER"])).toEqual(["feed", "messages", "messaging_postbacks"]);
  });
});
