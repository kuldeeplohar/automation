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

async function activeConnection() {
  const u = await createVerifiedUser(s);
  const actor = actorFor(u);
  await s.connections.start(actor);
  await s.connections.saveChecklist(actor, { bmAdmin: true, page: true, igProfessional: true });
  await s.connections.saveFeatures(actor, { features: ["PAGE_PUBLISH", "IG_PUBLISH"] });
  await s.connections.saveCredentials(actor, { appId: fakeMeta.state.appId, appSecret: fakeMeta.state.appSecret, accessToken: fakeMeta.state.token });
  await s.connections.validate(actor);
  await s.connections.selectAssets(actor, { pageIds: ["111"], instagramIds: ["17841400000000001"] });
  await s.connections.runCapabilityTest(actor);
  const conn = (await s.repos.metaConnections.findCurrent(u.workspace.id))!;
  return { u, actor, conn };
}

describe("daily health check", () => {
  it("keeps a healthy connection active and records the check", async () => {
    const { u } = await activeConnection();
    s.clock.advance(25 * 60 * 60 * 1000);
    expect(await s.health.runDue()).toMatchObject({ HEALTHY: 1 });
    const conn = await s.repos.metaConnections.findCurrent(u.workspace.id);
    expect(conn?.status).toBe("ACTIVE");
    expect(conn?.lastCheckedAt?.getTime()).toBe(s.clock.now().getTime());
  });

  it("skips connections checked in the last 24 hours", async () => {
    await activeConnection();
    expect(await s.health.runDue()).toMatchObject({ HEALTHY: 0 });
  });

  it("a revoked token sets NEEDS_RECONNECT, pauses work, notifies by email and locks features", async () => {
    const { u, conn } = await activeConnection();
    const paused: string[] = [];
    s.health.addListener({ onConnectionPaused: async (_ws, id) => void paused.push(id) });
    fakeMeta.state.tokenValid = false;
    s.clock.advance(25 * 60 * 60 * 1000);

    expect(await s.health.runDue()).toMatchObject({ NEEDS_RECONNECT: 1 });
    const after = await s.repos.metaConnections.findCurrent(u.workspace.id);
    expect(after?.status).toBe("NEEDS_RECONNECT");
    expect(paused).toEqual([conn.id]);
    const [note] = (await s.notifications.list(u.workspace.id, {})).items;
    expect(note?.type).toBe("CONNECTION_NEEDS_RECONNECT");
    expect(s.mailer.sent.at(-1)?.to).toBe(u.email);
    const [account] = await s.repos.socialAccounts.listForWorkspace(u.workspace.id);
    await expect(s.capabilities.assertAvailable(u.workspace.id, account!.id, account!.platform === "FACEBOOK" ? "PAGE_PUBLISH" : "IG_PUBLISH")).rejects.toMatchObject({
      code: "FEATURE_LOCKED",
    });
  });

  it("a lost scope sets NEEDS_RECONNECT and marks the feature MISSING_SCOPE", async () => {
    const { u } = await activeConnection();
    fakeMeta.state.scopes = fakeMeta.state.scopes.filter((x) => x !== "instagram_content_publish");
    s.clock.advance(25 * 60 * 60 * 1000);
    await s.health.runDue();
    const conn = await s.repos.metaConnections.findCurrent(u.workspace.id);
    expect(conn?.status).toBe("NEEDS_RECONNECT");
    expect(conn?.statusReason).toMatch(/instagram_content_publish/);
    const ig = (await s.repos.socialAccounts.listForWorkspace(u.workspace.id)).find((a) => a.platform === "INSTAGRAM");
    expect(ig?.capabilities.IG_PUBLISH?.state).toBe("MISSING_SCOPE");
  });

  it("an expired token sets NEEDS_RECONNECT", async () => {
    const { u } = await activeConnection();
    fakeMeta.state.expiresAt = Math.floor(s.clock.now().getTime() / 1000) + 3600;
    s.clock.advance(25 * 60 * 60 * 1000);
    await s.health.runDue();
    expect((await s.repos.metaConnections.findCurrent(u.workspace.id))?.status).toBe("NEEDS_RECONNECT");
  });

  it("a new valid token restores the connection", async () => {
    const { u, actor } = await activeConnection();
    fakeMeta.state.tokenValid = false;
    s.clock.advance(25 * 60 * 60 * 1000);
    await s.health.runDue();

    const newToken = `EAA${"N".repeat(60)}`;
    fakeMeta.state.token = newToken;
    fakeMeta.state.tokenValid = true;
    await s.connections.updateToken(actor, { accessToken: newToken });
    expect((await s.repos.metaConnections.findCurrent(u.workspace.id))?.status).toBe("ACTIVE");
    const accounts = await s.repos.socialAccounts.listForWorkspace(u.workspace.id);
    expect(accounts.every((a) => a.status === "ACTIVE")).toBe(true);
    expect((await s.notifications.list(u.workspace.id, {})).items[0]?.type).toBe("CONNECTION_RESTORED");
  });

  it("a token from another app is refused on reconnect", async () => {
    const { actor } = await activeConnection();
    fakeMeta.state.token = `EAA${"O".repeat(60)}`;
    fakeMeta.state.tokenAppId = "5555555";
    await expect(s.connections.updateToken(actor, { accessToken: fakeMeta.state.token })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("leaves the status alone when Meta is unreachable", async () => {
    const { u } = await activeConnection();
    metaServer.use(
      (await import("msw")).http.get("https://graph.facebook.com/:v/debug_token", () => Response.error()),
    );
    s.clock.advance(25 * 60 * 60 * 1000);
    expect(await s.health.runDue()).toMatchObject({ ERROR: 1 });
    expect((await s.repos.metaConnections.findCurrent(u.workspace.id))?.status).toBe("ACTIVE");
  });
});
