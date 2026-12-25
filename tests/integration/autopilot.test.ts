import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { WorkspaceModel } from "@/modules/users/repositories/workspace.model";
import { actorFor } from "../support/actors";
import { clearDb, connectTestDb, disconnectTestDb, seedPlans } from "../support/db";
import { handlers as metaHandlers, fakeMeta } from "../support/fake-meta";
import { openAiHandlers, openAiState, resetOpenAi, variant } from "../support/fake-openai";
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

async function setupFacebook() {
  const u = await createVerifiedUser(s);
  const actor = actorFor(u);
  await s.connections.start(actor);
  await s.connections.saveChecklist(actor, { bmAdmin: true, page: true, igProfessional: true });
  await s.connections.saveFeatures(actor, { features: ["PAGE_PUBLISH"] });
  await s.connections.saveCredentials(actor, { appId: fakeMeta.state.appId, appSecret: fakeMeta.state.appSecret, accessToken: fakeMeta.state.token });
  await s.connections.validate(actor);
  await s.connections.selectAssets(actor, { pageIds: ["111"], instagramIds: [] });
  await s.connections.runCapabilityTest(actor);
  const [fb] = await s.repos.socialAccounts.listForWorkspace(u.workspace.id);
  return { u, actor, fb: fb! };
}

const base = (fbId: string) => ({ enabled: true, topics: ["Winter chai", "Samosa combo"], days: [0, 1, 2, 3, 4, 5, 6], times: ["13:00"], targets: [{ socialAccountId: fbId, format: "FB_POST" }], dailyCap: 1, language: null });

describe("autopilot", () => {
  it("defaults to approval: drafts a post for the slot and asks for approval", async () => {
    const { u, actor, fb } = await setupFacebook();
    const cfg = await s.autopilot.save(actor, { ...base(fb.id), mode: "REQUIRE_APPROVAL" });
    // Clock: 12:00 IST; first slot is at least 3 h ahead -> tomorrow 13:00 IST.
    expect(cfg.nextSlotAt?.toISOString()).toBe("2026-12-24T07:30:00.000Z");
    openAiState.responses.push({ variants: [variant()] });
    s.clock.advance(22 * 3600_000);
    expect(await s.autopilot.runDue()).toBe(1);

    const posts = (await s.posts.list(actor, {}, {})).items;
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ status: "PENDING_APPROVAL", source: "AUTOPILOT" });
    expect(posts[0]!.scheduledAt?.toISOString()).toBe("2026-12-24T07:30:00.000Z");
    expect((await s.notifications.list(u.workspace.id, {})).items[0]?.title).toMatch(/approval/);
    // Bulk model for autopilot.
    expect((openAiState.requests.find((r) => r.path === "responses")!.body as { model: string }).model).toBe("gpt-6-luna");
    const after = await s.autopilot.get(actor);
    expect(after.nextSlotAt?.toISOString()).toBe("2026-12-25T07:30:00.000Z");
    expect(after.topicCursor).toBe(1);
    // Running again before the next slot does nothing.
    expect(await s.autopilot.runDue()).toBe(0);

    // Approving schedules it like any other post.
    const approved = await s.posts.schedule(actor, { postId: posts[0]!.id, scheduledLocal: "2026-12-24T13:00" });
    expect(approved.status).toBe("SCHEDULED");
  });

  it("automatic publishing is a separate, confirmed opt-in", async () => {
    const { actor, fb } = await setupFacebook();
    await expect(s.autopilot.save(actor, { ...base(fb.id), mode: "AUTO_PUBLISH" })).rejects.toMatchObject({ code: "VALIDATION_FAILED", fieldErrors: { confirmAutoPublish: expect.any(Array) } });
    await s.autopilot.save(actor, { ...base(fb.id), mode: "AUTO_PUBLISH", confirmAutoPublish: true });
    openAiState.responses.push({ variants: [variant()] });
    s.clock.advance(22 * 3600_000);
    await s.autopilot.runDue();
    const [post] = (await s.posts.list(actor, {}, {})).items;
    expect(post?.status).toBe("SCHEDULED");
  });

  it("respects the daily cap and the banned-word check", async () => {
    const { u, actor, fb } = await setupFacebook();
    await WorkspaceModel.updateOne({ _id: u.workspace.id }, { $set: { brandProfile: { bannedWords: ["guaranteed"] } } });
    await s.autopilot.save(actor, { ...base(fb.id), times: ["13:00", "13:30"], mode: "AUTO_PUBLISH", confirmAutoPublish: true, dailyCap: 1 });
    openAiState.responses.push({ variants: [variant()] }, { variants: [variant({ facebookCaption: "Second post" })] });
    s.clock.advance(22.6 * 3600_000);
    await s.autopilot.runDue();
    const statuses = (await s.posts.list(actor, {}, {})).items.map((p) => p.status).sort();
    expect(statuses).toEqual(["PENDING_APPROVAL", "SCHEDULED"]);
    expect((await s.notifications.list(u.workspace.id, {})).items.some((n) => /daily limit/.test(n.body))).toBe(true);

    // Next day: two slots, both drafts contain a banned word, so neither is published automatically.
    openAiState.responses.push({ variants: [variant({ facebookCaption: "Results guaranteed!" })] }, { variants: [variant({ facebookCaption: "Taste guaranteed" })] });
    s.clock.advance(24 * 3600_000);
    expect(await s.autopilot.runDue()).toBe(2);
    const newest = (await s.posts.list(actor, {}, {})).items.slice(0, 2);
    expect(newest.every((p) => p.status === "PENDING_APPROVAL")).toBe(true);
    expect((await s.notifications.list(u.workspace.id, {})).items.slice(0, 2).every((n) => /banned word "guaranteed"/.test(n.body))).toBe(true);
  });

  it("pause stops new posts; failures skip the slot and notify", async () => {
    const { u, actor, fb } = await setupFacebook();
    await s.autopilot.save(actor, { ...base(fb.id), mode: "REQUIRE_APPROVAL" });
    await s.autopilot.setPaused(actor, true);
    s.clock.advance(22 * 3600_000);
    expect(await s.autopilot.runDue()).toBe(0);

    await s.autopilot.setPaused(actor, false);
    openAiState.responses.push("invalid", "invalid");
    expect(await s.autopilot.runDue()).toBe(1);
    const cfg = await s.autopilot.get(actor);
    expect(cfg.lastError).toMatch(/wrong format/);
    expect(cfg.nextSlotAt?.toISOString()).toBe("2026-12-25T07:30:00.000Z");
    expect((await s.notifications.list(u.workspace.id, {})).items[0]?.title).toBe("Autopilot skipped a post");
  });

  it("cannot target another workspace's accounts", async () => {
    const { fb } = await setupFacebook();
    const other = await createVerifiedUser(s);
    await expect(s.autopilot.save(actorFor(other), { ...base(fb.id), mode: "REQUIRE_APPROVAL" })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});
