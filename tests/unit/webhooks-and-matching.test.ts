import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseWebhook, verifySignature } from "@/integrations/meta/webhook-parser";
import { keywordMatch, matchRule, type AutomationRule } from "@/modules/automations/domain/automation";
import { isOptOut, normalizeText } from "@/modules/inbox/domain/inbox";
import { utf8Bytes } from "@/modules/inbox/services/messaging-policy.service";

const secret = "0123456789abcdef0123456789abcdef";
const sign = (body: string, key = secret) => `sha256=${createHmac("sha256", key).update(body).digest("hex")}`;

describe("webhook signature", () => {
  const body = '{"object":"page","entry":[]}';
  it("accepts the right signature and rejects forged ones", () => {
    expect(verifySignature(Buffer.from(body), sign(body), secret)).toBe(true);
    expect(verifySignature(Buffer.from(body), sign(body, "wrong-secret"), secret)).toBe(false);
    expect(verifySignature(Buffer.from(`${body} `), sign(body), secret)).toBe(false);
    expect(verifySignature(Buffer.from(body), null, secret)).toBe(false);
    expect(verifySignature(Buffer.from(body), "sha1=abc", secret)).toBe(false);
    expect(verifySignature(Buffer.from(body), "sha256=1234", secret)).toBe(false);
  });
});

describe("webhook parser", () => {
  it("parses a batch of Messenger messages, echoes and Page comments", () => {
    const events = parseWebhook({
      object: "page",
      entry: [
        {
          id: "111",
          time: 1,
          messaging: [
            { sender: { id: "u1" }, recipient: { id: "111" }, timestamp: 1798000000000, message: { mid: "m1", text: "Price?" } },
            { sender: { id: "111" }, recipient: { id: "u1" }, timestamp: 1798000000500, message: { mid: "m2", text: "Hi", is_echo: true } },
            { sender: { id: "u1" }, recipient: { id: "111" }, timestamp: 1798000000600, read: { watermark: 1 } },
          ],
          changes: [{ field: "feed", value: { item: "comment", verb: "add", comment_id: "c1", post_id: "111_9", parent_id: "111_9", from: { id: "u2", name: "Asha" }, message: "PRICE please", created_time: 1798000001 } }],
        },
      ],
    });
    expect(events).toHaveLength(3);
    expect(events[0]).toMatchObject({ kind: "message", platform: "FACEBOOK", senderId: "u1", text: "Price?", externalId: "m1", isEcho: false });
    expect(events[1]?.isEcho).toBe(true);
    expect(events[2]).toMatchObject({ kind: "comment", senderName: "Asha", postId: "111_9", parentId: null });
  });

  it("parses Instagram comments and messages, and ignores unknown payloads", () => {
    const events = parseWebhook({
      object: "instagram",
      entry: [{ id: "ig1", time: 1798000000, changes: [{ field: "comments", value: { id: "17", text: "LINK", from: { id: "u9", username: "ravi" }, media: { id: "m77" } } }], messaging: [{ sender: { id: "u9" }, timestamp: 1, message: { mid: "igm1", text: "नमस्ते" } }] }],
    });
    expect(events.map((e) => e.kind).sort()).toEqual(["comment", "message"]);
    expect(events.find((e) => e.kind === "comment")).toMatchObject({ platform: "INSTAGRAM", postId: "m77", senderName: "ravi" });
    expect(parseWebhook({ object: "user", entry: [{}] })).toEqual([]);
    expect(parseWebhook("nonsense")).toEqual([]);
  });
});

describe("keyword matching", () => {
  it("is case-insensitive and safe for Hindi, Hinglish and emoji", () => {
    expect(keywordMatch("PRICE kya hai?", ["price"], "ANY")).toBe(true);
    expect(keywordMatch("कीमत क्या है", ["कीमत"], "ANY")).toBe(true);
    expect(keywordMatch("bhai 🔥 offer batao", ["🔥", "offer"], "CONTAINS")).toBe(true);
    expect(keywordMatch("bhai offer batao", ["🔥", "offer"], "CONTAINS")).toBe(false);
    expect(keywordMatch("  Menu! ", ["menu"], "EXACT")).toBe(true);
    expect(keywordMatch("menu please", ["menu"], "EXACT")).toBe(false);
    expect(normalizeText("ＰＲＩＣＥ")).toBe("price");
  });

  it("checks working hours in the workspace time zone", () => {
    const rule = { enabled: true, trigger: { type: "ANY_MESSAGE", keywords: [], match: "ANY", postIds: [] }, conditions: { workingHours: { days: [0, 1, 2, 3, 4], start: "09:00", end: "18:00" }, oncePerContact: false } } as unknown as AutomationRule;
    const ctx = { kind: "message" as const, platform: "FACEBOOK" as const, text: "hi", postId: null, isFirstMessage: false, timezone: "Asia/Kolkata" };
    expect(matchRule(rule, { ...ctx, at: new Date("2026-12-23T05:00:00Z") }).matched).toBe(true); // Wed 10:30 IST
    expect(matchRule(rule, { ...ctx, at: new Date("2026-12-23T13:00:00Z") }).reason).toMatch(/working hours/); // 18:30 IST
    expect(matchRule(rule, { ...ctx, at: new Date("2026-12-26T05:00:00Z") }).matched).toBe(false); // Saturday
  });
});

describe("opt-out and limits", () => {
  it.each([
    ["STOP", true],
    ["stop.", true],
    ["Band Karo", true],
    ["UNSUBSCRIBE!", true],
    ["please stop sending", false],
    ["stop by tomorrow?", false],
  ])("%j -> %s", (text, out) => {
    expect(isOptOut(text)).toBe(out);
  });
  it("supports extra opt-out words from settings", () => {
    expect(isOptOut("Mat bhejo", ["mat bhejo"])).toBe(true);
  });
  it("counts Hindi in UTF-8 bytes", () => {
    expect(utf8Bytes("नमस्ते")).toBe(18);
    expect(utf8Bytes("hello")).toBe(5);
  });
});
