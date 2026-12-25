import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import sharp from "sharp";
import { actorFor } from "../support/actors";
import { clearDb, connectTestDb, disconnectTestDb, seedPlans } from "../support/db";
import { handlers as metaHandlers, fakeMeta } from "../support/fake-meta";
import { openAiHandlers, resetOpenAi } from "../support/fake-openai";
import { buildTestServices, createVerifiedUser, type TestServices } from "../support/services";

const server = setupServer(...metaHandlers, ...openAiHandlers);
let s: TestServices;

beforeAll(async () => {
  server.listen({ onUnhandledFrame: "error" });
  await connectTestDb();
});
afterAll(async () => {
  server.close();
  await disconnectTestDb();
});
afterEach(() => server.resetHandlers());
beforeEach(async () => {
  await clearDb();
  await seedPlans();
  resetOpenAi();
  fakeMeta.reset();
  s = buildTestServices();
  fakeMeta.state.now = () => s.clock.now();
});

const adminOf = (u: Awaited<ReturnType<typeof createVerifiedUser>>) => ({ ...actorFor(u), role: "ADMIN" as const });

async function connect(u: Awaited<ReturnType<typeof createVerifiedUser>>, features = ["PAGE_PUBLISH", "IG_PUBLISH", "INSIGHTS"]) {
  const actor = actorFor(u);
  await s.connections.start(actor);
  await s.connections.saveChecklist(actor, { bmAdmin: true, page: true, igProfessional: true });
  await s.connections.saveFeatures(actor, { features });
  await s.connections.saveCredentials(actor, { appId: fakeMeta.state.appId, appSecret: fakeMeta.state.appSecret, accessToken: fakeMeta.state.token });
  await s.connections.validate(actor);
  await s.connections.selectAssets(actor, { pageIds: ["111"], instagramIds: ["17841400000000001"] });
  await s.connections.runCapabilityTest(actor);
}

describe("admin access", () => {
  it("a normal user cannot use any admin API", async () => {
    const u = actorFor(await createVerifiedUser(s));
    const calls: Array<() => Promise<unknown>> = [
      () => s.admin.users(u, {}, {}),
      () => s.admin.setUserStatus(u, u.userId, "SUSPENDED"),
      () => s.admin.changePlan(u, u.userId, u.userId),
      () => s.admin.plans(u),
      () => s.admin.savePlan(u, {}),
      () => s.admin.connectionHealth(u),
      () => s.admin.jobs(u, "DEAD", {}),
      () => s.admin.requeueJob(u, u.userId),
      () => s.admin.webhookHealth(u),
      () => s.admin.audit(u, {}, {}),
      () => s.platform.setFlags(u, { publishing: false, aiStudio: true, autopilot: true, automations: true }),
      () => s.platform.setAnnouncement(u, { title: "x", body: "y", tone: "info", active: true, expiresAt: null }),
      () => s.aiSettings.view(u),
    ];
    for (const call of calls) await expect(call()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("suspending a user signs them out; admins cannot suspend themselves", async () => {
    const admin = adminOf(await createVerifiedUser(s));
    const target = await createVerifiedUser(s);
    await s.admin.setUserStatus(admin, target.user.id, "SUSPENDED");
    expect(await s.auth.authenticate(target.token)).toBeNull();
    await expect(s.admin.setUserStatus(admin, admin.userId, "SUSPENDED")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await s.admin.setUserStatus(admin, target.user.id, "ACTIVE");
    await expect(s.auth.login({ email: target.email, password: target.password }, { requestId: "r", ip: "203.0.113.50", userAgent: "t" })).resolves.toBeTruthy();
  });

  it("plans and plan changes apply to limits", async () => {
    const admin = adminOf(await createVerifiedUser(s));
    const target = await createVerifiedUser(s);
    const pro = (await s.admin.plans(admin)).find((p) => p.slug === "pro")!;
    await s.admin.changePlan(admin, target.user.id, pro.id);
    const ws = await s.workspaces.primaryForUser(target.user.id);
    expect((await s.usage.summary(ws)).plan?.slug).toBe("pro");
    await expect(s.admin.savePlan(admin, { slug: "Bad Slug!", name: "x", isDefault: false, active: true, limits: {} })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const custom = await s.admin.savePlan(admin, { slug: "agency", name: "Agency", isDefault: false, active: true, limits: { accounts: 50, postsPerMonth: null, aiTextPerMonth: 5000, aiImagesPerMonth: 500, automations: null, storageBytes: null } });
    expect(custom.limits.postsPerMonth).toBeNull();
  });

  it("connection health never exposes secrets", async () => {
    const owner = await createVerifiedUser(s);
    await connect(owner);
    const admin = adminOf(await createVerifiedUser(s));
    const health = await s.admin.connectionHealth(admin);
    const json = JSON.stringify(health);
    expect(health.list).toHaveLength(1);
    expect(health.list[0]).toMatchObject({ status: "ACTIVE", accounts: 2 });
    expect(json).not.toContain("enc:v1");
    expect(json).not.toContain(fakeMeta.state.appSecret);
    expect(json).not.toContain(fakeMeta.state.token);
  });
});

describe("feature flags and announcements", () => {
  it("turning features off stops them everywhere", async () => {
    const admin = adminOf(await createVerifiedUser(s));
    const u = await createVerifiedUser(s);
    await connect(u);
    await s.platform.setFlags(admin, { publishing: false, aiStudio: false, autopilot: true, automations: true });
    await expect(s.ai.generate(actorFor(u), { topic: "chai", platforms: ["FACEBOOK"], format: "FB_POST" })).rejects.toMatchObject({ code: "FEATURE_LOCKED" });
    const [fb] = (await s.repos.socialAccounts.listForWorkspace(u.workspace.id)).filter((a) => a.platform === "FACEBOOK");
    const draft = await s.posts.saveDraft(actorFor(u), { content: "hi", targets: [{ socialAccountId: fb!.id, format: "FB_POST" }] });
    await expect(s.posts.publishNow(actorFor(u), draft.id)).rejects.toMatchObject({ code: "FEATURE_LOCKED" });
  });

  it("announcements show until they expire", async () => {
    const admin = adminOf(await createVerifiedUser(s));
    await s.platform.setAnnouncement(admin, { title: "Maintenance", body: "Tonight 11 pm", tone: "warning", active: true, expiresAt: new Date(s.clock.now().getTime() + 3600_000).toISOString() });
    expect((await s.platform.announcement())?.title).toBe("Maintenance");
    s.clock.advance(2 * 3600_000);
    expect(await s.platform.announcement()).toBeNull();
  });
});

describe("analytics", () => {
  it("counts the workspace's own activity and shows Instagram insights when available", async () => {
    const u = await createVerifiedUser(s);
    await connect(u);
    const actor = actorFor(u);
    const [fb] = (await s.repos.socialAccounts.listForWorkspace(u.workspace.id)).filter((a) => a.platform === "FACEBOOK");
    const draft = await s.posts.saveDraft(actor, { content: "analytics test", targets: [{ socialAccountId: fb!.id, format: "FB_POST" }] });
    await s.posts.publishNow(actor, draft.id);
    const { JobRunner } = await import("@/modules/jobs/services/job-runner");
    const r = new JobRunner(s.repos.jobs, { "publish.target": (job) => s.publish.publishTarget(job.payload as never, job) }, { workerId: "w", concurrency: 1, leaseMs: 60_000, pollMs: 5, now: () => s.clock.now() });
    await r.tick();

    const summary = await s.analytics.summary(actor, 7);
    expect(summary.posts.published).toBe(1);
    expect(summary.posts.byDay.reduce((n, d) => n + d.facebook, 0)).toBe(1);
    expect(summary.instagram[0]?.metrics).toEqual({ reach: 100, accounts_engaged: 200, total_interactions: 300 });
    await expect(s.analytics.summary(actor, 5)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });

    const other = await createVerifiedUser(s);
    expect((await s.analytics.summary(actorFor(other), 7)).posts.published).toBe(0);
    void sharp;
  });
});
