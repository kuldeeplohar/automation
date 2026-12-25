import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { actorFor } from "../support/actors";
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

describe("tenant isolation", () => {
  it("workspaces are only found by their owner", async () => {
    const a = await createVerifiedUser(s);
    const b = await createVerifiedUser(s);
    expect(await s.repos.workspaces.findForOwner(a.workspace.id, a.user.id)).not.toBeNull();
    expect(await s.repos.workspaces.findForOwner(a.workspace.id, b.user.id)).toBeNull();
    await expect(s.workspaces.getForOwner(a.workspace.id, b.user.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await s.repos.workspaces.update(a.workspace.id, b.user.id, { name: "hijacked" })).toBeNull();
    expect((await s.repos.workspaces.findForOwner(a.workspace.id, a.user.id))?.name).not.toBe("hijacked");
  });

  it("usage counters are scoped by workspace", async () => {
    const a = await createVerifiedUser(s);
    const b = await createVerifiedUser(s);
    await s.usage.reserve(a.workspace, "posts", 3);
    expect(await s.repos.usageCounters.listForWorkspace(b.workspace.id)).toEqual([]);
    expect((await s.repos.usageCounters.listForWorkspace(a.workspace.id))[0]?.used).toBe(3);
    await s.repos.usageCounters.deleteForWorkspace(b.workspace.id);
    expect((await s.repos.usageCounters.listForWorkspace(a.workspace.id))[0]?.used).toBe(3);
  });

  it("audit logs are scoped by workspace", async () => {
    const a = await createVerifiedUser(s);
    const b = await createVerifiedUser(s);
    const aLogs = await s.repos.auditLogs.listForWorkspace(a.workspace.id, {});
    const bLogs = await s.repos.auditLogs.listForWorkspace(b.workspace.id, {});
    expect(aLogs.items.length).toBeGreaterThan(0);
    expect(aLogs.items.every((l) => l.workspaceId === a.workspace.id)).toBe(true);
    expect(bLogs.items.some((l) => l.workspaceId === a.workspace.id)).toBe(false);
  });

  it("invalid ids are treated as not found, never as a query", async () => {
    const a = await createVerifiedUser(s);
    expect(await s.repos.workspaces.findForOwner("not-an-id", a.user.id)).toBeNull();
    expect(await s.repos.workspaces.findForOwner({ $ne: null } as unknown as string, a.user.id)).toBeNull();
    expect(await s.repos.users.findById("{\"$gt\":\"\"}")).toBeNull();
  });

  it("a normal user cannot use admin services", async () => {
    const a = await createVerifiedUser(s);
    await expect(s.adminOverview.overview(actorFor(a))).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("an admin can", async () => {
    const a = await createVerifiedUser(s);
    const overview = await s.adminOverview.overview({ ...actorFor(a), role: "ADMIN" });
    expect(overview.users.active).toBeGreaterThan(0);
  });
});
