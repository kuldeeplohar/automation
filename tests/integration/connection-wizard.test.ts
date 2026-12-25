import mongoose from "mongoose";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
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
});

const ALL_FEATURES = ["PAGE_PUBLISH", "IG_PUBLISH", "INSIGHTS", "PAGE_COMMENTS", "IG_COMMENTS", "MESSENGER", "IG_MESSAGES", "IG_COMMENT_WEBHOOKS"];

async function throughValidation(actor: ReturnType<typeof actorFor>, features = ALL_FEATURES, creds?: Partial<{ appId: string; appSecret: string; accessToken: string }>) {
  await s.connections.start(actor);
  await s.connections.saveChecklist(actor, { bmAdmin: true, page: true, igProfessional: true });
  await s.connections.saveFeatures(actor, { features });
  await s.connections.saveCredentials(actor, {
    appId: creds?.appId ?? fakeMeta.state.appId,
    appSecret: creds?.appSecret ?? fakeMeta.state.appSecret,
    accessToken: creds?.accessToken ?? fakeMeta.state.token,
  });
  return s.connections.validate(actor);
}

function check(conn: Awaited<ReturnType<typeof throughValidation>>, id: string) {
  return conn.wizard.validation?.checks.find((c) => c.id === id);
}

describe("connection wizard", () => {
  it("runs end to end: validate, select, subscribe webhooks, test, activate", async () => {
    const u = await createVerifiedUser(s);
    const actor = actorFor(u);
    const validated = await throughValidation(actor);
    expect(validated.wizard.validation?.passed).toBe(true);
    expect(validated.wizard.step).toBe("select");
    expect(check(validated, "proof")?.status).toBe("PASS");
    expect(check(validated, "expiry")?.detail).toMatch(/does not expire/);
    expect(validated.wizard.discovered.map((d) => d.pageId)).toEqual(["111", "222"]);

    await s.connections.selectAssets(actor, { pageIds: ["111"], instagramIds: ["17841400000000001"] });
    const webhook = await s.connections.webhookDetails(actor);
    expect(webhook.callbackUrl).toMatch(/^https:\/\/panel\.example\.test\/api\/webhooks\/meta\/[A-Za-z0-9_-]{30,}$/);
    expect(webhook.verifyToken).toBeTruthy();

    const sub = await s.connections.subscribeWebhooks(actor);
    expect(sub.subscribed).toBe(1);
    expect(fakeMeta.state.subscribed.get("111")).toEqual(["feed", "messages", "messaging_postbacks"]);

    const accounts = await s.connections.runCapabilityTest(actor);
    const page = accounts.find((a) => a.platform === "FACEBOOK")!;
    const ig = accounts.find((a) => a.platform === "INSTAGRAM")!;
    expect(page.capabilities.PAGE_PUBLISH?.state).toBe("AVAILABLE");
    expect(page.capabilities.PAGE_COMMENTS?.state).toBe("AVAILABLE");
    expect(page.capabilities.MESSENGER?.state).toBe("UNVERIFIED");
    expect(ig.capabilities.IG_PUBLISH?.state).toBe("AVAILABLE");
    expect(ig.capabilities.INSIGHTS?.state).toBe("AVAILABLE");
    expect(ig.capabilities.IG_COMMENTS?.state).toBe("AVAILABLE");
    expect(ig.capabilities.IG_MESSAGES?.state).toBe("UNVERIFIED");
    expect(ig.capabilities.IG_COMMENT_WEBHOOKS?.state).toBe("NEEDS_ADVANCED_ACCESS");

    const conn = await s.repos.metaConnections.findCurrent(u.workspace.id);
    expect(conn?.status).toBe("ACTIVE");
    // After activation the verify token is no longer shown.
    expect((await s.connections.webhookDetails(actor)).verifyToken).toBeNull();
  });

  it("stores secrets encrypted and never returns them", async () => {
    const u = await createVerifiedUser(s);
    const actor = actorFor(u);
    await throughValidation(actor);
    await s.connections.selectAssets(actor, { pageIds: ["111"], instagramIds: [] });

    const raw = JSON.stringify(await mongoose.connection.db!.collection("metaConnections").find().toArray()) + JSON.stringify(await mongoose.connection.db!.collection("socialAccounts").find().toArray());
    expect(raw).not.toContain(fakeMeta.state.appSecret);
    expect(raw).not.toContain(fakeMeta.state.token);
    expect(raw).not.toContain(fakeMeta.state.pages[0]!.accessToken);
    expect(raw).toContain("enc:v1:");

    const overview = JSON.stringify(await s.connections.overview(actor));
    expect(overview).not.toContain(fakeMeta.state.appSecret);
    expect(overview).not.toContain(fakeMeta.state.token);
    expect(overview).not.toContain("enc:v1:");
    expect(overview).toContain(`••••${fakeMeta.state.token.slice(-4)}`);
  });

  it("fails clearly for a wrong App Secret", async () => {
    const u = await createVerifiedUser(s);
    const conn = await throughValidation(actorFor(u), ALL_FEATURES, { appSecret: "ffffffffffffffffffffffffffffffff" });
    expect(conn.wizard.validation?.passed).toBe(false);
    expect(check(conn, "token")).toMatchObject({ status: "FAIL" });
    expect(check(conn, "token")?.detail).toMatch(/App ID or App Secret/);
  });

  it("fails when the token belongs to another app, or lacks scopes", async () => {
    fakeMeta.reset({ tokenAppId: "999999999" });
    const u = await createVerifiedUser(s);
    const other = await throughValidation(actorFor(u));
    expect(check(other, "token")?.detail).toMatch(/different app/);

    fakeMeta.reset({ scopes: ["pages_show_list", "pages_read_engagement", "instagram_basic"] });
    const u2 = await createVerifiedUser(s);
    const missing = await throughValidation(actorFor(u2), ["PAGE_PUBLISH", "MESSENGER"]);
    expect(check(missing, "scopes")).toMatchObject({ status: "FAIL" });
    expect(check(missing, "scopes")?.detail).toMatch(/pages_manage_posts/);
    expect(check(missing, "scopes")?.detail).toMatch(/pages_messaging/);
  });

  it("an account connected to one workspace cannot be connected to another", async () => {
    const a = await createVerifiedUser(s);
    await throughValidation(actorFor(a));
    await s.connections.selectAssets(actorFor(a), { pageIds: ["111"], instagramIds: [] });

    const b = await createVerifiedUser(s);
    const conn = await throughValidation(actorFor(b));
    expect(conn.wizard.discovered.find((d) => d.pageId === "111")?.claimedElsewhere).toBe(true);
    expect(check(conn, "ownership")?.status).toBe("WARN");
    await expect(s.connections.selectAssets(actorFor(b), { pageIds: ["111"], instagramIds: [] })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(s.connections.selectAssets(actorFor(b), { pageIds: ["222"], instagramIds: [] })).resolves.toBeTruthy();
  });

  it("respects the plan's account limit", async () => {
    fakeMeta.reset({
      pages: [1, 2, 3].map((n) => ({ id: `${n}00`, name: `P${n}`, tasks: ["MANAGE"], accessToken: `EAAP${n}${"x".repeat(30)}` })),
    });
    const u = await createVerifiedUser(s);
    await throughValidation(actorFor(u), ["PAGE_PUBLISH"]);
    await expect(s.connections.selectAssets(actorFor(u), { pageIds: ["100", "200", "300"], instagramIds: [] })).rejects.toMatchObject({ code: "QUOTA_EXCEEDED" });
  });

  it("cannot skip ahead in the wizard", async () => {
    const u = await createVerifiedUser(s);
    await s.connections.start(actorFor(u));
    await expect(s.connections.goToStep(actorFor(u), "test")).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(s.connections.selectAssets(actorFor(u), { pageIds: ["111"], instagramIds: [] })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("a live test failure locks the feature with Meta's explanation", async () => {
    fakeMeta.reset({ failInsights: true });
    const u = await createVerifiedUser(s);
    await throughValidation(actorFor(u));
    await s.connections.selectAssets(actorFor(u), { pageIds: [], instagramIds: ["17841400000000001"] });
    const [ig] = await s.connections.runCapabilityTest(actorFor(u));
    expect(ig!.capabilities.INSIGHTS?.state).toBe("BLOCKED");
    expect(ig!.capabilities.INSIGHTS?.reason).toMatch(/TRACE10/);
    await expect(s.capabilities.assertAvailable(u.workspace.id, ig!.id, "INSIGHTS")).rejects.toMatchObject({ code: "FEATURE_LOCKED" });
    await expect(s.capabilities.assertAvailable(u.workspace.id, ig!.id, "IG_PUBLISH")).resolves.toBeTruthy();
  });

  it("Advanced Access declaration keeps the feature locked until a live event", async () => {
    const u = await createVerifiedUser(s);
    await throughValidation(actorFor(u));
    await s.connections.selectAssets(actorFor(u), { pageIds: [], instagramIds: ["17841400000000001"] });
    const [ig] = await s.connections.runCapabilityTest(actorFor(u));
    await expect(s.connections.declareAdvancedAccess(actorFor(u), { accountId: ig!.id, feature: "IG_COMMENT_WEBHOOKS" })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const declared = await s.connections.declareAdvancedAccess(actorFor(u), { accountId: ig!.id, feature: "IG_COMMENT_WEBHOOKS", confirm: true });
    expect(declared.capabilities.IG_COMMENT_WEBHOOKS?.state).toBe("UNVERIFIED");
    await expect(s.capabilities.assertAvailable(u.workspace.id, ig!.id, "IG_COMMENT_WEBHOOKS")).rejects.toMatchObject({ code: "FEATURE_LOCKED" });
    expect(await s.capabilities.recordLiveEvent(u.workspace.id, ig!.id, "IG_COMMENT_WEBHOOKS")).toBe(true);
    await expect(s.capabilities.assertAvailable(u.workspace.id, ig!.id, "IG_COMMENT_WEBHOOKS")).resolves.toBeTruthy();
  });

  it("another user cannot use or see this workspace's accounts", async () => {
    const a = await createVerifiedUser(s);
    await throughValidation(actorFor(a));
    await s.connections.selectAssets(actorFor(a), { pageIds: ["111"], instagramIds: [] });
    const [page] = await s.repos.socialAccounts.listForWorkspace(a.workspace.id);

    const b = await createVerifiedUser(s);
    expect(await s.repos.socialAccounts.findById(b.workspace.id, page!.id)).toBeNull();
    expect(await s.repos.socialAccounts.getPageTokenEnc(b.workspace.id, page!.id)).toBeNull();
    await expect(s.capabilities.assertAvailable(b.workspace.id, page!.id, "PAGE_PUBLISH")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(s.connections.declareAdvancedAccess(actorFor(b), { accountId: page!.id, feature: "IG_COMMENT_WEBHOOKS", confirm: true })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await s.connections.overview(actorFor(b))).connection).toBeNull();
  });

  it("disconnect erases secrets and releases accounts", async () => {
    const u = await createVerifiedUser(s);
    await throughValidation(actorFor(u));
    await s.connections.selectAssets(actorFor(u), { pageIds: ["111"], instagramIds: [] });
    await s.connections.disconnect(actorFor(u));
    expect(await s.repos.metaConnections.findCurrent(u.workspace.id)).toBeNull();
    const doc = await mongoose.connection.db!.collection("metaConnections").findOne({});
    expect(doc?.appSecretEnc).toBeNull();
    expect(doc?.tokenEnc).toBeNull();
    const acc = await mongoose.connection.db!.collection("socialAccounts").findOne({});
    expect(acc?.claimed).toBe(false);
    expect(acc?.pageTokenEnc).toBeNull();
  });
});

describe("webhook subscription check", () => {
  it("echoes the challenge only for the right verify token", async () => {
    const u = await createVerifiedUser(s);
    await s.connections.start(actorFor(u));
    const conn = (await s.repos.metaConnections.findCurrent(u.workspace.id))!;
    const { verifyToken } = await s.connections.webhookDetails(actorFor(u));
    expect(await s.webhookVerification.verifySubscription(conn.webhookKey, { mode: "subscribe", verifyToken, challenge: "12345" })).toBe("12345");
    expect(await s.webhookVerification.verifySubscription(conn.webhookKey, { mode: "subscribe", verifyToken: "wrong", challenge: "12345" })).toBeNull();
    expect(await s.webhookVerification.verifySubscription("unknown-key-unknown-key-123", { mode: "subscribe", verifyToken, challenge: "12345" })).toBeNull();
    expect(await s.webhookVerification.verifySubscription(conn.webhookKey, { mode: "unsubscribe", verifyToken, challenge: "12345" })).toBeNull();
    expect(await s.webhookVerification.verifySubscription(conn.webhookKey, { mode: "subscribe", verifyToken, challenge: "<script>" })).toBeNull();
  });
});

describe("wizard navigation", () => {
  it("moves past the instructions-only app step, but no other step can be skipped", async () => {
    const u = await createVerifiedUser(s);
    const actor = actorFor(u);
    await s.connections.start(actor);
    await s.connections.saveChecklist(actor, { bmAdmin: true, page: true, igProfessional: true });
    expect((await s.connections.goToStep(actor, "system-user")).wizard.step).toBe("system-user");
    await expect(s.connections.goToStep(actor, "credentials")).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect((await s.connections.goToStep(actor, "checklist")).wizard.step).toBe("checklist");
    // Progress is kept: the furthest step can be opened again.
    expect((await s.connections.goToStep(actor, "system-user")).wizard.reached).toBe("system-user");
    await s.connections.saveFeatures(actor, { features: ["PAGE_PUBLISH"] });
    await s.connections.saveCredentials(actor, { appId: fakeMeta.state.appId, appSecret: fakeMeta.state.appSecret, accessToken: fakeMeta.state.token });
    await s.connections.validate(actor);
    await s.connections.goToStep(actor, "credentials");
    expect((await s.connections.goToStep(actor, "select")).wizard.step).toBe("select");
    // Changing features invalidates validation and later steps.
    await s.connections.goToStep(actor, "system-user");
    const changed = await s.connections.saveFeatures(actor, { features: ["PAGE_PUBLISH", "MESSENGER"] });
    expect(changed.wizard.validation).toBeNull();
    await expect(s.connections.goToStep(actor, "select")).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});
