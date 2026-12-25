import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { UsageCounterModel } from "@/modules/plans/repositories/usage-counter.model";
import { newId } from "@/shared/db/ids";
import { clearDb, connectTestDb, disconnectTestDb, seedPlans } from "../support/db";
import { buildTestServices, createVerifiedUser, type TestServices } from "../support/services";

let s: TestServices;

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(async () => {
  await clearDb();
  await seedPlans();
  s = buildTestServices();
});

describe("atomic quota", () => {
  it("never goes over the limit under concurrent reservations", async () => {
    const ws = newId();
    const results = await Promise.all(Array.from({ length: 25 }, () => s.repos.usageCounters.reserve(ws, "aiText", "2026-12", 1, 10)));
    expect(results.filter((r) => r !== null)).toHaveLength(10);
    const [counter] = await s.repos.usageCounters.listForWorkspace(ws);
    expect(counter?.used).toBe(10);
  });

  it("allows exactly up to the limit, refuses above it", async () => {
    const ws = newId();
    expect(await s.repos.usageCounters.reserve(ws, "posts", "2026-12", 9, 10)).toBe(9);
    expect(await s.repos.usageCounters.reserve(ws, "posts", "2026-12", 1, 10)).toBe(10);
    expect(await s.repos.usageCounters.reserve(ws, "posts", "2026-12", 1, 10)).toBeNull();
    expect(await s.repos.usageCounters.reserve(newId(), "posts", "2026-12", 11, 10)).toBeNull();
  });

  it("refunds a reservation and never goes below zero", async () => {
    const ws = newId();
    await s.repos.usageCounters.reserve(ws, "aiImages", "2026-12", 2, 5);
    await s.repos.usageCounters.release(ws, "aiImages", "2026-12", 5);
    expect((await s.repos.usageCounters.listForWorkspace(ws))[0]?.used).toBe(0);
  });

  it("supports unlimited plans", async () => {
    const ws = newId();
    expect(await s.repos.usageCounters.reserve(ws, "posts", "2026-12", 1000, null)).toBe(1000);
  });

  it("enforces one counter per workspace, metric and period", async () => {
    const ws = newId();
    await s.repos.usageCounters.reserve(ws, "posts", "2026-12", 1, null);
    await expect(UsageCounterModel.create({ workspaceId: ws, metric: "posts", period: "2026-12", used: 1 })).rejects.toThrow(/E11000/);
  });

  it("UsageService uses the plan limit and the workspace's month", async () => {
    const u = await createVerifiedUser(s);
    for (let i = 0; i < 10; i++) await s.usage.reserve(u.workspace, "aiImages");
    await expect(s.usage.reserve(u.workspace, "aiImages")).rejects.toMatchObject({ code: "QUOTA_EXCEEDED" });
    const summary = await s.usage.summary(u.workspace);
    expect(summary.period).toBe("2026-12");
    expect(summary.metrics.find((m) => m.metric === "aiImages")).toMatchObject({ used: 10, limit: 10 });
  });
});
