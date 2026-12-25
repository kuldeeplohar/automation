import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { argon2PasswordHasher } from "@/shared/crypto/password";
import { clearDb, connectTestDb, disconnectTestDb, seedPlans } from "../support/db";
import { buildTestServices, createVerifiedUser, ctx, type TestServices } from "../support/services";

let s: TestServices;

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(async () => {
  await clearDb();
  await seedPlans();
  s = buildTestServices();
});

describe("account deletion", () => {
  it("requires the password and the typed confirmation", async () => {
    const u = await createVerifiedUser(s);
    await expect(s.account.deleteAccount(u.user.id, { password: u.password, confirm: "delete" }, ctx())).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(s.account.deleteAccount(u.user.id, { password: "wrong password", confirm: "DELETE" }, ctx())).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
    });
  });

  it("removes the user, workspace, sessions, tokens and workspace data, and leaves other users alone", async () => {
    const a = await createVerifiedUser(s);
    const b = await createVerifiedUser(s);
    await s.usage.reserve(a.workspace, "posts", 2);
    await s.usage.reserve(b.workspace, "posts", 1);

    await s.account.deleteAccount(a.user.id, { password: a.password, confirm: "DELETE" }, ctx());

    const db = mongoose.connection.db!;
    const aId = new mongoose.Types.ObjectId(a.user.id);
    const aWs = new mongoose.Types.ObjectId(a.workspace.id);
    expect(await db.collection("users").countDocuments({ _id: aId })).toBe(0);
    expect(await db.collection("workspaces").countDocuments({ ownerId: aId })).toBe(0);
    expect(await db.collection("sessions").countDocuments({ userId: aId })).toBe(0);
    expect(await db.collection("authTokens").countDocuments({ userId: aId })).toBe(0);
    expect(await db.collection("usageCounters").countDocuments({ workspaceId: aWs })).toBe(0);
    expect(await db.collection("auditLogs").countDocuments({ workspaceId: aWs })).toBe(0);
    expect(await s.auth.authenticate(a.token)).toBeNull();

    expect(await s.auth.authenticate(b.token)).not.toBeNull();
    expect((await s.repos.usageCounters.listForWorkspace(b.workspace.id))[0]?.used).toBe(1);
  });

  it("will not delete the last admin", async () => {
    const passwordHash = await argon2PasswordHasher.hash("admin password 1");
    const admin = await s.repos.users.create({ email: "root@example.com", name: "Root", passwordHash, role: "ADMIN", emailVerifiedAt: new Date() });
    await expect(s.account.deleteAccount(admin.id, { password: "admin password 1", confirm: "DELETE" }, ctx())).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("data export", () => {
  it("contains the user's data and no secrets or hashes", async () => {
    const u = await createVerifiedUser(s);
    await s.usage.reserve(u.workspace, "posts", 1);
    const data = await s.account.exportData(u.user.id, ctx());
    const json = JSON.stringify(data);
    expect(json).toContain(u.email);
    expect(json).not.toMatch(/passwordHash|tokenHash|\$argon2/);
    expect(json).not.toContain(u.token);
    expect((data.workspaces as Array<{ data: { usage: unknown[] } }>)[0]?.data.usage).toHaveLength(1);
  });
});
