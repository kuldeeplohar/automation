import sharp from "sharp";
import { http, HttpResponse } from "msw";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { JobModel } from "@/modules/jobs/repositories/job.model";
import { JobRunner } from "@/modules/jobs/services/job-runner";
import type { PublishJobPayload } from "@/modules/posts/services/publish.service";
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

const HOUR = 3600_000;

function runner(workerId = "worker-1") {
  return new JobRunner(
    s.repos.jobs,
    { "publish.target": (job) => s.publish.publishTarget(job.payload as unknown as PublishJobPayload, { attempts: job.attempts, maxAttempts: job.maxAttempts }) },
    { workerId, concurrency: 1, leaseMs: 60_000, pollMs: 10, now: () => s.clock.now(), random: () => 0.5 },
  );
}

async function setup(features = ["PAGE_PUBLISH", "IG_PUBLISH"]) {
  const u = await createVerifiedUser(s);
  const actor = actorFor(u);
  await s.connections.start(actor);
  await s.connections.saveChecklist(actor, { bmAdmin: true, page: true, igProfessional: true });
  await s.connections.saveFeatures(actor, { features });
  await s.connections.saveCredentials(actor, { appId: fakeMeta.state.appId, appSecret: fakeMeta.state.appSecret, accessToken: fakeMeta.state.token });
  await s.connections.validate(actor);
  await s.connections.selectAssets(actor, { pageIds: ["111"], instagramIds: ["17841400000000001"] });
  await s.connections.runCapabilityTest(actor);
  const accounts = await s.repos.socialAccounts.listForWorkspace(u.workspace.id);
  const fb = accounts.find((a) => a.platform === "FACEBOOK")!;
  const ig = accounts.find((a) => a.platform === "INSTAGRAM")!;

  const body = await sharp({ create: { width: 1080, height: 1080, channels: 3, background: "#0a7" } }).png().toBuffer();
  const req = await s.media.requestUpload(actor, { fileName: "chai.png", contentType: "image/png", bytes: body.length });
  s.storage.simulateUpload(req.upload.url.replace("https://media.example.test/upload/", ""), body, "image/png");
  const image = await s.media.completeUpload(actor, req.assetId);
  return { u, actor, fb, ig, image };
}

/** 13:00 IST on the test clock's day (the clock starts at 12:00 IST). */
const ONE_PM = "2026-12-23T13:00";

async function scheduleBoth(ctx: Awaited<ReturnType<typeof setup>>, caption = "Fresh masala chai, ₹20 ☕ #chai") {
  const draft = await s.posts.saveDraft(ctx.actor, {
    content: caption,
    mediaIds: [ctx.image.id],
    targets: [
      { socialAccountId: ctx.ig.id, format: "IG_IMAGE" },
      { socialAccountId: ctx.fb.id, format: "FB_POST" },
    ],
  });
  return s.posts.schedule(ctx.actor, { postId: draft.id, scheduledLocal: ONE_PM });
}

async function drain(r = runner(), max = 10) {
  for (let i = 0; i < max; i++) if (!(await r.tick())) break;
}

describe("scheduling", () => {
  it("rejects past times and locked accounts, and validates each target separately", async () => {
    const ctx = await setup(["PAGE_PUBLISH"]);
    const draft = await s.posts.saveDraft(ctx.actor, { content: "hi", mediaIds: [ctx.image.id], targets: [{ socialAccountId: ctx.fb.id, format: "FB_POST" }] });
    await expect(s.posts.schedule(ctx.actor, { postId: draft.id, scheduledLocal: "2026-12-23T11:00" })).rejects.toMatchObject({ code: "VALIDATION_FAILED", fieldErrors: { scheduledAt: ["Choose a time in the future."] } });

    // Instagram publishing was not turned on: that target is locked, the Facebook one is fine.
    await s.posts.saveDraft(ctx.actor, { postId: draft.id, content: "hi", mediaIds: [ctx.image.id], targets: [{ socialAccountId: ctx.fb.id, format: "FB_POST" }, { socialAccountId: ctx.ig.id, format: "IG_IMAGE" }] });
    const v = await s.posts.validate(ctx.actor, draft.id, null);
    expect(v.ok).toBe(false);
    expect(v.targets.find((t) => t.socialAccountId === ctx.fb.id)?.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(v.targets.find((t) => t.socialAccountId === ctx.ig.id)?.issues.map((i) => i.code)).toContain("FEATURE_LOCKED");
  });

  it("stores UTC and creates one job per target at the scheduled time", async () => {
    const ctx = await setup();
    const post = await scheduleBoth(ctx);
    expect(post.status).toBe("SCHEDULED");
    expect(post.scheduledAt?.toISOString()).toBe("2026-12-23T07:30:00.000Z");
    const jobs = await JobModel.find().lean();
    expect(jobs).toHaveLength(2);
    expect(jobs.every((j) => j.runAt.toISOString() === "2026-12-23T07:30:00.000Z")).toBe(true);
    // Nothing runs early.
    expect(await runner().tick()).toBe(false);
  });
});

describe("publishing", () => {
  it("publishes to Instagram and Facebook once, with permalinks", async () => {
    const ctx = await setup();
    const post = await scheduleBoth(ctx);
    s.clock.advance(2 * HOUR);
    await drain();
    const done = await s.posts.get(ctx.actor, post.id);
    expect(done.status).toBe("PUBLISHED");
    expect(done.targets.every((t) => t.status === "PUBLISHED" && t.permalink)).toBe(true);
    expect(fakeMeta.state.publishCalls).toBe(1);
    expect(fakeMeta.state.igMedia).toHaveLength(1);
    expect(fakeMeta.state.fbPosts).toHaveLength(1);
    expect(fakeMeta.state.igMedia[0]?.caption).toBe("Fresh masala chai, ₹20 ☕ #chai");
    // Running the queue again does nothing.
    await drain();
    expect(fakeMeta.state.publishCalls).toBe(1);
  });

  it("waits for slow containers without blocking the worker and without new containers", async () => {
    const ctx = await setup(["IG_PUBLISH"]);
    fakeMeta.state.containerPolls = 8;
    const draft = await s.posts.saveDraft(ctx.actor, { content: "slow", mediaIds: [ctx.image.id], targets: [{ socialAccountId: ctx.ig.id, format: "IG_IMAGE" }] });
    await s.posts.schedule(ctx.actor, { postId: draft.id, scheduledLocal: ONE_PM });
    s.clock.advance(2 * HOUR);
    await runner().tick();
    const job = (await JobModel.findOne().lean())!;
    expect(job.status).toBe("QUEUED");
    expect(job.attempts).toBe(0);
    for (let i = 0; i < 5; i++) {
      s.clock.advance(61_000);
      await runner().tick();
    }
    expect((await s.posts.get(ctx.actor, draft.id)).status).toBe("PUBLISHED");
    expect(fakeMeta.state.calls.filter((c) => c.startsWith("container:"))).toHaveLength(1);
    expect(fakeMeta.state.publishCalls).toBe(1);
  });

  it("publish timeout after Meta created the post: finds it, does not post twice", async () => {
    const ctx = await setup(["IG_PUBLISH"]);
    fakeMeta.state.publishBehaviour = "timeout-after-create";
    const draft = await s.posts.saveDraft(ctx.actor, { content: "timeout case", mediaIds: [ctx.image.id], targets: [{ socialAccountId: ctx.ig.id, format: "IG_IMAGE" }] });
    await s.posts.schedule(ctx.actor, { postId: draft.id, scheduledLocal: ONE_PM });
    s.clock.advance(2 * HOUR);
    await drain();
    const done = await s.posts.get(ctx.actor, draft.id);
    expect(done.targets[0]).toMatchObject({ status: "PUBLISHED", externalPostId: fakeMeta.state.igMedia[0]!.id });
    expect(fakeMeta.state.publishCalls).toBe(1);
    expect(fakeMeta.state.igMedia).toHaveLength(1);
  });

  it("publish timeout before Meta created anything: retries safely and posts exactly once", async () => {
    const ctx = await setup(["IG_PUBLISH"]);
    fakeMeta.state.publishBehaviour = "timeout-before-create";
    const draft = await s.posts.saveDraft(ctx.actor, { content: "retry case", mediaIds: [ctx.image.id], targets: [{ socialAccountId: ctx.ig.id, format: "IG_IMAGE" }] });
    await s.posts.schedule(ctx.actor, { postId: draft.id, scheduledLocal: ONE_PM });
    s.clock.advance(2 * HOUR);
    await runner().tick();
    expect((await JobModel.findOne().lean())?.status).toBe("QUEUED");
    s.clock.advance(31_000);
    await runner().tick();
    expect((await s.posts.get(ctx.actor, draft.id)).status).toBe("PUBLISHED");
    expect(fakeMeta.state.igMedia).toHaveLength(1);
    expect(fakeMeta.state.publishCalls).toBe(2);
  });

  it("marks NEEDS_REVIEW when the outcome cannot be confirmed", async () => {
    const ctx = await setup(["IG_PUBLISH"]);
    fakeMeta.state.publishBehaviour = "timeout-after-create";
    metaServer.use(http.get("https://graph.facebook.com/:v/:igId/media", () => HttpResponse.json({ error: { message: "down", code: 2 } }, { status: 500 })));
    const draft = await s.posts.saveDraft(ctx.actor, { content: "unsure", mediaIds: [ctx.image.id], targets: [{ socialAccountId: ctx.ig.id, format: "IG_IMAGE" }] });
    await s.posts.schedule(ctx.actor, { postId: draft.id, scheduledLocal: ONE_PM });
    s.clock.advance(2 * HOUR);
    await drain();
    const post = await s.posts.get(ctx.actor, draft.id);
    expect(post.targets[0]?.status).toBe("NEEDS_REVIEW");
    expect((await s.notifications.list(ctx.u.workspace.id, {})).items[0]?.type).toBe("PUBLISH_NEEDS_REVIEW");
    // No automatic second attempt.
    s.clock.advance(HOUR);
    await drain();
    expect(fakeMeta.state.publishCalls).toBe(1);
    // The person checked: it is live.
    const resolved = await s.posts.resolveReview(ctx.actor, { targetId: post.targets[0]!.id, resolution: "MARK_PUBLISHED", confirm: true });
    expect(resolved.status).toBe("PUBLISHED");
  });

  it("Facebook post timeout: finds the post instead of posting again", async () => {
    const ctx = await setup(["PAGE_PUBLISH"]);
    fakeMeta.state.feedBehaviour = "timeout-after-create";
    const draft = await s.posts.saveDraft(ctx.actor, { content: "text only", targets: [{ socialAccountId: ctx.fb.id, format: "FB_POST" }] });
    await s.posts.schedule(ctx.actor, { postId: draft.id, scheduledLocal: ONE_PM });
    s.clock.advance(2 * HOUR);
    await drain();
    expect((await s.posts.get(ctx.actor, draft.id)).targets[0]?.status).toBe("PUBLISHED");
    expect(fakeMeta.state.fbPosts).toHaveLength(1);
  });

  it("one failed target does not fail the other (PARTIAL), and keeps Meta's trace id", async () => {
    const ctx = await setup();
    fakeMeta.state.publishBehaviour = "permission-error";
    const post = await scheduleBoth(ctx);
    s.clock.advance(2 * HOUR);
    await drain();
    const done = await s.posts.get(ctx.actor, post.id);
    expect(done.status).toBe("PARTIAL");
    const ig = done.targets.find((t) => t.platform === "INSTAGRAM")!;
    expect(ig.status).toBe("FAILED");
    expect(ig.lastError).toMatchObject({ traceId: "TRACEP", retryable: false });
    expect(ig.attempts).toBe(1);
    expect(done.targets.find((t) => t.platform === "FACEBOOK")?.status).toBe("PUBLISHED");
    expect((await s.notifications.list(ctx.u.workspace.id, {})).items.some((n) => n.type === "PUBLISH_FAILED")).toBe(true);
  });

  it("publishes once after a worker crash (stale lease)", async () => {
    const ctx = await setup(["IG_PUBLISH"]);
    const draft = await s.posts.saveDraft(ctx.actor, { content: "crash", mediaIds: [ctx.image.id], targets: [{ socialAccountId: ctx.ig.id, format: "IG_IMAGE" }] });
    await s.posts.schedule(ctx.actor, { postId: draft.id, scheduledLocal: ONE_PM });
    s.clock.advance(2 * HOUR);
    // Worker A claims the job and dies.
    expect(await s.repos.jobs.claimNext("worker-A", s.clock.now(), 60_000)).not.toBeNull();
    expect(await runner("worker-B").tick()).toBe(false);
    s.clock.advance(61_000);
    await drain(runner("worker-B"));
    expect((await s.posts.get(ctx.actor, draft.id)).status).toBe("PUBLISHED");
    expect(fakeMeta.state.igMedia).toHaveLength(1);
  });

  it("unschedule cancels jobs and returns the monthly quota; old jobs never publish", async () => {
    const ctx = await setup();
    const post = await scheduleBoth(ctx);
    expect((await s.usage.summary(ctx.u.workspace)).metrics.find((m) => m.metric === "posts")?.used).toBe(1);
    await s.posts.unschedule(ctx.actor, post.id);
    expect((await s.usage.summary(ctx.u.workspace)).metrics.find((m) => m.metric === "posts")?.used).toBe(0);
    expect(await JobModel.countDocuments({ status: "CANCELLED" })).toBe(2);
    // A stale job from the old version must not publish even if it runs.
    const stale = await s.publish.publishTarget({ workspaceId: ctx.u.workspace.id, postId: post.id, targetId: post.targets[0]!.id, version: post.version }, { attempts: 1, maxAttempts: 5 });
    expect(stale.kind).toBe("done");
    expect(fakeMeta.state.publishCalls).toBe(0);
  });

  it("respects Instagram's publishing limit from the API", async () => {
    const ctx = await setup(["IG_PUBLISH"]);
    fakeMeta.state.quotaUsed = 100;
    const draft = await s.posts.saveDraft(ctx.actor, { content: "quota", mediaIds: [ctx.image.id], targets: [{ socialAccountId: ctx.ig.id, format: "IG_IMAGE" }] });
    await s.posts.schedule(ctx.actor, { postId: draft.id, scheduledLocal: ONE_PM });
    s.clock.advance(2 * HOUR);
    await runner().tick();
    const job = (await JobModel.findOne().lean())!;
    expect(job.status).toBe("QUEUED");
    expect(job.lastError?.message).toMatch(/limit of 100 posts/);
    expect(fakeMeta.state.publishCalls).toBe(0);
  });

  it("another workspace cannot read, edit or schedule this post", async () => {
    const ctx = await setup(["PAGE_PUBLISH"]);
    const draft = await s.posts.saveDraft(ctx.actor, { content: "mine", targets: [{ socialAccountId: ctx.fb.id, format: "FB_POST" }] });
    const other = await createVerifiedUser(s);
    const actor = actorFor(other);
    await expect(s.posts.get(actor, draft.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(s.posts.saveDraft(actor, { postId: draft.id, content: "hijack" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(s.posts.schedule(actor, { postId: draft.id, scheduledLocal: ONE_PM })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(s.posts.saveDraft(actor, { content: "x", targets: [{ socialAccountId: ctx.fb.id, format: "FB_POST" }] })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(s.posts.saveDraft(actor, { content: "x", mediaIds: [ctx.image.id] })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});
