import { createHmac } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { JobModel } from "@/modules/jobs/repositories/job.model";
import { MessageModel } from "@/modules/inbox/repositories/inbox.model";
import { actorFor } from "../support/actors";
import { clearDb, connectTestDb, disconnectTestDb, seedPlans } from "../support/db";
import { fakeMeta, metaServer } from "../support/fake-meta";
import { buildTestServices, createVerifiedUser, type TestServices } from "../support/services";

let s: TestServices;

beforeAll(async () => {
  metaServer.listen({ onUnhandledFrame: "error" });
  await connectTestDb();
});
afterAll(async () => {
  metaServer.close();
  await disconnectTestDb();
});
afterEach(() => metaServer.resetHandlers());
beforeEach(async () => {
  await clearDb();
  await seedPlans();
  fakeMeta.reset();
  s = buildTestServices();
  fakeMeta.state.now = () => s.clock.now();
});

const ALL = ["PAGE_PUBLISH", "IG_PUBLISH", "PAGE_COMMENTS", "IG_COMMENTS", "MESSENGER", "IG_MESSAGES", "IG_COMMENT_WEBHOOKS"];

async function setup() {
  const u = await createVerifiedUser(s);
  const actor = actorFor(u);
  await s.connections.start(actor);
  await s.connections.saveChecklist(actor, { bmAdmin: true, page: true, igProfessional: true });
  await s.connections.saveFeatures(actor, { features: ALL });
  await s.connections.saveCredentials(actor, { appId: fakeMeta.state.appId, appSecret: fakeMeta.state.appSecret, accessToken: fakeMeta.state.token });
  await s.connections.validate(actor);
  await s.connections.selectAssets(actor, { pageIds: ["111"], instagramIds: ["17841400000000001"] });
  await s.connections.runCapabilityTest(actor);
  const conn = (await s.repos.metaConnections.findCurrent(u.workspace.id))!;
  const accounts = await s.repos.socialAccounts.listForWorkspace(u.workspace.id);
  return { u, actor, conn, fb: accounts.find((a) => a.platform === "FACEBOOK")!, ig: accounts.find((a) => a.platform === "INSTAGRAM")! };
}

const sign = (body: string) => `sha256=${createHmac("sha256", fakeMeta.state.appSecret).update(body).digest("hex")}`;
let seq = 0;
const msg = (text: string, from = "user-1", page = "111", at?: Date) => ({ sender: { id: from }, recipient: { id: page }, timestamp: (at ?? s.clock.now()).getTime(), message: { mid: `mid.${++seq}`, text } });
const fbDelivery = (messaging: unknown[], changes: unknown[] = []) => JSON.stringify({ object: "page", entry: [{ id: "111", time: Date.now(), messaging, changes }] });
const fbComment = (text: string, id = `c${++seq}`, from = "user-2") => ({ field: "feed", value: { item: "comment", verb: "add", comment_id: id, post_id: "111_5", parent_id: "111_5", from: { id: from, name: "Asha" }, message: text, created_time: Math.floor(s.clock.now().getTime() / 1000) } });

async function deliver(conn: { webhookKey: string }, body: string, signature = sign(body)) {
  return s.webhookIngest.ingest(conn.webhookKey, Buffer.from(body), signature);
}

async function processAll() {
  const jobs = await JobModel.find({ type: "webhook.process", status: "QUEUED" }).lean();
  for (const j of jobs) {
    await JobModel.updateOne({ _id: j._id }, { $set: { status: "SUCCEEDED" } });
    await s.webhookProcess.process(String((j.payload as { eventId: string }).eventId));
  }
}

async function unlockMessenger(ctx: Awaited<ReturnType<typeof setup>>) {
  await s.capabilities.startLiveTest(ctx.u.workspace.id, ctx.fb.id, "MESSENGER");
  s.clock.advance(1000);
  await deliver(ctx.conn, fbDelivery([msg("test from a friend", "friend-1")]));
  await processAll();
  expect((await s.repos.socialAccounts.findById(ctx.u.workspace.id, ctx.fb.id))?.capabilities.MESSENGER?.state).toBe("AVAILABLE");
}

const replyRule = (accountId: string, extra: Record<string, unknown> = {}) => ({
  accountId,
  name: "Price reply",
  trigger: { type: "MESSAGE_KEYWORD", keywords: ["price", "कीमत"], match: "ANY" },
  conditions: { workingHours: null, oncePerContact: false },
  actions: [{ type: "SEND_TEXT", text: "Masala chai ₹20 hai." }],
  ...extra,
});

describe("webhook delivery", () => {
  it("rejects forged signatures and unknown keys; stores valid events once", async () => {
    const ctx = await setup();
    const body = fbDelivery([msg("hello")]);
    expect(await deliver(ctx.conn, body, sign(`${body}x`))).toEqual({ status: "BAD_SIGNATURE" });
    expect(await s.webhookIngest.ingest("no-such-key-no-such-key-1234", Buffer.from(body), sign(body))).toEqual({ status: "UNKNOWN_KEY" });
    expect(await deliver(ctx.conn, body)).toMatchObject({ status: "OK", stored: 1 });
    // Meta retries the same delivery: stored once, processed once.
    expect(await deliver(ctx.conn, body)).toMatchObject({ status: "OK", stored: 0, duplicates: 1 });
    await processAll();
    await processAll();
    expect(await MessageModel.countDocuments({ direction: "IN" })).toBe(1);
  });

  it("ignores echoes and events for accounts outside the connection", async () => {
    const ctx = await setup();
    const echo = fbDelivery([{ sender: { id: "111" }, recipient: { id: "u" }, timestamp: 1, message: { mid: "e1", text: "our reply", is_echo: true } }]);
    expect(await deliver(ctx.conn, echo)).toMatchObject({ stored: 0, ignored: 1 });
    const other = JSON.stringify({ object: "page", entry: [{ id: "999", messaging: [msg("hi", "u", "999")] }] });
    expect(await deliver(ctx.conn, other)).toMatchObject({ stored: 0, ignored: 1 });
  });

  it("keeps the newest inbound time when events arrive out of order", async () => {
    const ctx = await setup();
    const newer = s.clock.now();
    await deliver(ctx.conn, fbDelivery([msg("second", "user-7", "111", newer)]));
    await deliver(ctx.conn, fbDelivery([msg("first", "user-7", "111", new Date(newer.getTime() - 3600_000))]));
    await processAll();
    const [conv] = (await s.inbox.conversations(ctx.actor, {}, {})).items;
    expect(conv?.contact?.lastInboundAt?.getTime()).toBe(newer.getTime());
  });
});

describe("capability live test", () => {
  it("Messenger stays locked until a test from a person with no app role", async () => {
    const ctx = await setup();
    expect(ctx.fb.capabilities.MESSENGER?.state).toBe("UNVERIFIED");
    await deliver(ctx.conn, fbDelivery([msg("random message before the test")]));
    await processAll();
    expect((await s.repos.socialAccounts.findById(ctx.u.workspace.id, ctx.fb.id))?.capabilities.MESSENGER?.state).toBe("UNVERIFIED");
    await unlockMessenger(ctx);
  });
});

describe("automation and messaging policy", () => {
  it("replies to a keyword within the window, with the automated-chat notice once", async () => {
    const ctx = await setup();
    await unlockMessenger(ctx);
    await s.automations.save(ctx.actor, replyRule(ctx.fb.id));
    await deliver(ctx.conn, fbDelivery([msg("Bhai कीमत kya hai?")]));
    await processAll();
    expect(fakeMeta.state.sent).toHaveLength(1);
    expect(fakeMeta.state.sent[0]!.message.text).toMatch(/^This is an automated reply\.[\s\S]*Masala chai ₹20 hai\.$/);
    expect(fakeMeta.state.sent[0]!.tag).toBeNull();

    s.clock.advance(60_000);
    await deliver(ctx.conn, fbDelivery([msg("price again?")]));
    await processAll();
    expect(fakeMeta.state.sent[1]!.message.text).toBe("Masala chai ₹20 hai.");
    const runs = await s.automations.runs(ctx.actor);
    expect(runs.filter((r) => r.result === "FIRED")).toHaveLength(2);
  });

  it("does not message after 24 hours, and never starts a conversation", async () => {
    const ctx = await setup();
    await unlockMessenger(ctx);
    const [conv] = (await s.inbox.conversations(ctx.actor, {}, {})).items;
    s.clock.advance(25 * 3600_000);
    await expect(s.inbox.send(ctx.actor, { conversationId: conv!.id, text: "Hello again" })).rejects.toMatchObject({ code: "VALIDATION_FAILED", publicMessage: expect.stringMatching(/24 hours/) });
    const contact = (await s.inboxRepo.upsertContact(ctx.u.workspace.id, { accountId: ctx.fb.id, platform: "FACEBOOK", scopedUserId: "stranger", name: null, at: s.clock.now() })).contact;
    const res = await s.policy.send({ workspaceId: ctx.u.workspace.id, accountId: ctx.fb.id, contactId: contact.id, kind: "TEXT", text: "Hi!", sentBy: "AUTOMATION" });
    expect(res).toMatchObject({ status: "BLOCKED", reason: expect.stringMatching(/has not messaged you/) });
  });

  it("opt-out words stop automation immediately", async () => {
    const ctx = await setup();
    await unlockMessenger(ctx);
    await s.automations.save(ctx.actor, replyRule(ctx.fb.id, { trigger: { type: "ANY_MESSAGE", keywords: [], match: "ANY" } }));
    await deliver(ctx.conn, fbDelivery([msg("BAND KARO", "user-9")]));
    await processAll();
    s.clock.advance(1000);
    await deliver(ctx.conn, fbDelivery([msg("price?", "user-9")]));
    await processAll();
    expect(fakeMeta.state.sent.filter((x) => x.recipient.id === "user-9")).toHaveLength(0);
  });

  it("a human reply pauses automation for that contact", async () => {
    const ctx = await setup();
    await unlockMessenger(ctx);
    await s.automations.save(ctx.actor, replyRule(ctx.fb.id, { trigger: { type: "ANY_MESSAGE", keywords: [], match: "ANY" } }));
    const [conv] = (await s.inbox.conversations(ctx.actor, {}, {})).items;
    await s.inbox.send(ctx.actor, { conversationId: conv!.id, text: "Hi, Ravi here from the shop" });
    s.clock.advance(1000);
    await deliver(ctx.conn, fbDelivery([msg("thanks!", "friend-1")]));
    await processAll();
    const runs = await s.automations.runs(ctx.actor);
    expect(runs[0]).toMatchObject({ result: "FAILED", reason: expect.stringMatching(/person from your team/) });
    expect(fakeMeta.state.sent.map((x) => x.message.text)).toEqual(["Hi, Ravi here from the shop"]);
  });

  it("emergency stop blocks every automated send", async () => {
    const ctx = await setup();
    await unlockMessenger(ctx);
    await s.automations.save(ctx.actor, replyRule(ctx.fb.id));
    await s.automations.setStopped(ctx.actor, true);
    await deliver(ctx.conn, fbDelivery([msg("price")]));
    await processAll();
    expect(fakeMeta.state.sent).toHaveLength(0);
  });

  it("human agent tag is off by default and never used by automation", async () => {
    const ctx = await setup();
    await unlockMessenger(ctx);
    const [conv] = (await s.inbox.conversations(ctx.actor, {}, {})).items;
    s.clock.advance(30 * 3600_000);
    await expect(s.inbox.send(ctx.actor, { conversationId: conv!.id, text: "Sorry for the delay", useHumanAgentTag: true })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const { workspaceId: _w, stopped: _s, ...current } = await s.automations.getSettings(ctx.actor);
    await s.automations.saveSettings(ctx.actor, { ...current, humanAgentTagApproved: true });
    await s.inbox.send(ctx.actor, { conversationId: conv!.id, text: "Sorry for the delay", useHumanAgentTag: true });
    expect(fakeMeta.state.sent.at(-1)?.tag).toBe("HUMAN_AGENT");
  });

  it("private reply: once per comment, within 7 days; public replies work", async () => {
    const ctx = await setup();
    await unlockMessenger(ctx);
    await s.automations.save(ctx.actor, {
      accountId: ctx.fb.id,
      name: "Comment to DM",
      trigger: { type: "COMMENT_KEYWORD", keywords: ["price"], match: "ANY" },
      conditions: { workingHours: null, oncePerContact: false },
      actions: [{ type: "PRIVATE_REPLY", text: "Details aapke inbox mein bheje hain." }, { type: "PUBLIC_REPLY", text: "Check your inbox!" }],
    });
    await deliver(ctx.conn, fbDelivery([], [fbComment("PRICE?", "c-1")]));
    await processAll();
    expect(fakeMeta.state.sent).toHaveLength(1);
    expect(fakeMeta.state.sent[0]!.recipient).toEqual({ comment_id: "c-1" });
    expect(fakeMeta.state.replies).toEqual([{ commentId: "c-1", message: "Check your inbox!" }]);

    const comment = (await s.inbox.comments(ctx.actor, {}, {})).items[0]!;
    await expect(s.inbox.replyToComment(ctx.actor, { messageId: comment.id, kind: "PRIVATE_REPLY", text: "again" })).rejects.toMatchObject({ publicMessage: expect.stringMatching(/already sent/) });

    // A follow-up message to the commenter is only allowed after they reply.
    const blocked = await s.policy.send({ workspaceId: ctx.u.workspace.id, accountId: ctx.fb.id, contactId: comment.contactId, kind: "TEXT", text: "follow-up", sentBy: "AUTOMATION" });
    expect(blocked.status).toBe("BLOCKED");

    await deliver(ctx.conn, fbDelivery([], [fbComment("old comment", "c-2")]));
    await processAll();
    s.clock.advance(8 * 24 * 3600_000);
    const old = (await s.inbox.comments(ctx.actor, {}, {})).items.find((m) => m.externalId === "c-2")!;
    await expect(s.inbox.replyToComment(ctx.actor, { messageId: old.id, kind: "PRIVATE_REPLY", text: "hi" })).rejects.toMatchObject({ publicMessage: expect.stringMatching(/7 days/) });
  });

  it("Instagram messages are limited to 1000 bytes (Hindi uses ~3 bytes per letter)", async () => {
    const ctx = await setup();
    await s.capabilities.startLiveTest(ctx.u.workspace.id, ctx.ig.id, "IG_MESSAGES");
    s.clock.advance(1000);
    const igBody = JSON.stringify({ object: "instagram", entry: [{ id: ctx.ig.externalId, time: 1, messaging: [{ sender: { id: "ig-user" }, timestamp: s.clock.now().getTime(), message: { mid: "igm-1", text: "hi" } }] }] });
    await deliver(ctx.conn, igBody);
    await processAll();
    const [conv] = (await s.inbox.conversations(ctx.actor, { accountId: ctx.ig.id }, {})).items;
    await expect(s.inbox.send(ctx.actor, { conversationId: conv!.id, text: "न".repeat(334) })).rejects.toMatchObject({ publicMessage: expect.stringMatching(/1000 bytes/) });
    await s.inbox.send(ctx.actor, { conversationId: conv!.id, text: "न".repeat(333) });
    expect(fakeMeta.state.sent.at(-1)?.pageId).toBe("111");
  });

  it("Instagram comment automation stays locked without Advanced Access", async () => {
    const ctx = await setup();
    expect(ctx.ig.capabilities.IG_COMMENT_WEBHOOKS?.state).toBe("NEEDS_ADVANCED_ACCESS");
    const { rule } = await s.automations.save(ctx.actor, {
      accountId: ctx.ig.id,
      name: "IG comment",
      trigger: { type: "COMMENT_KEYWORD", keywords: ["link"], match: "ANY" },
      conditions: { workingHours: null, oncePerContact: false },
      actions: [{ type: "PRIVATE_REPLY", text: "Here you go" }],
      enabled: true,
    });
    expect(rule.enabled).toBe(false);
    await expect(s.capabilities.startLiveTest(ctx.u.workspace.id, ctx.ig.id, "IG_COMMENT_WEBHOOKS")).rejects.toMatchObject({ code: "FEATURE_LOCKED" });
  });

  it("the simulator explains without sending; conflicts are reported", async () => {
    const ctx = await setup();
    await s.automations.save(ctx.actor, replyRule(ctx.fb.id));
    const sim = await s.automations.simulate(ctx.actor, { rule: replyRule(ctx.fb.id, { name: "Another" }), kind: "message", text: "PRICE batao" });
    expect(sim.matched).toBe(true);
    expect(sim.actions[0]!.preview).toMatch(/automated reply/);
    expect(sim.conflicts).toHaveLength(1);
    expect((await s.automations.simulate(ctx.actor, { rule: replyRule(ctx.fb.id), kind: "message", text: "hello" })).reason).toMatch(/No keyword/);
    expect(fakeMeta.state.sent).toHaveLength(0);
  });

  it("two workers processing the same event run the rule once", async () => {
    const ctx = await setup();
    await unlockMessenger(ctx);
    await s.automations.save(ctx.actor, replyRule(ctx.fb.id));
    await deliver(ctx.conn, fbDelivery([msg("price")]));
    const job = (await JobModel.findOne({ type: "webhook.process", status: "QUEUED" }).lean())!;
    const eventId = String((job.payload as { eventId: string }).eventId);
    await Promise.all([s.webhookProcess.process(eventId), s.webhookProcess.process(eventId)]);
    expect(fakeMeta.state.sent.filter((x) => x.message.text?.toString().includes("₹20"))).toHaveLength(1);
  });

  it("another workspace cannot read or reply to these conversations", async () => {
    const ctx = await setup();
    await unlockMessenger(ctx);
    const [conv] = (await s.inbox.conversations(ctx.actor, {}, {})).items;
    const other = actorFor(await createVerifiedUser(s));
    await expect(s.inbox.thread(other, conv!.id, {})).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(s.inbox.send(other, { conversationId: conv!.id, text: "x" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await s.inbox.conversations(other, {}, {})).items).toHaveLength(0);
    await expect(s.automations.save(other, replyRule(ctx.fb.id))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});

describe("Meta data-deletion callback", () => {
  const signedRequest = (userId: string, secret = fakeMeta.state.appSecret) => {
    const body = Buffer.from(JSON.stringify({ algorithm: "HMAC-SHA256", user_id: userId, issued_at: 1 })).toString("base64url");
    return `${createHmac("sha256", secret).update(body).digest("base64url")}.${body}`;
  };

  it("deletes only that person's messages and gives Meta a status code", async () => {
    const ctx = await setup();
    await deliver(ctx.conn, fbDelivery([msg("hello", "user-del"), msg("hi there", "user-keep")]));
    await processAll();
    expect(await MessageModel.countDocuments({})).toBe(2);

    expect(await s.dataDeletion.handle("unknown-key", signedRequest("user-del"))).toEqual({ status: "UNKNOWN_KEY" });
    expect(await s.dataDeletion.handle(ctx.conn.webhookKey, signedRequest("user-del", "wrong-secret"))).toEqual({ status: "BAD_SIGNATURE" });
    expect(await MessageModel.countDocuments({})).toBe(2);

    const res = await s.dataDeletion.handle(ctx.conn.webhookKey, signedRequest("user-del"));
    if (res.status !== "OK") throw new Error(res.status);
    expect(res.url).toContain(`/data-deletion/status?code=${res.confirmation_code}`);
    expect(await MessageModel.countDocuments({})).toBe(1);
    expect(await s.dataDeletion.status(res.confirmation_code)).toMatchObject({ code: res.confirmation_code });
    expect(await s.dataDeletion.status("nope")).toBeNull();
  });
});
