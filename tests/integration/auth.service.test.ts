import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { UserModel } from "@/modules/users/repositories/user.model";
import { SessionModel } from "@/modules/auth/repositories/session.model";
import { AuthTokenModel } from "@/modules/auth/repositories/auth-token.model";
import { hashToken } from "@/shared/crypto/tokens";
import { clearDb, connectTestDb, disconnectTestDb, seedPlans } from "../support/db";
import { buildTestServices, createVerifiedUser, ctx, tokenFromMail, type TestServices } from "../support/services";

let s: TestServices;

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(async () => {
  await clearDb();
  await seedPlans();
  s = buildTestServices();
});

describe("sign-up", () => {
  it("creates a USER with a workspace on the default plan and sends a verification link", async () => {
    const res = await s.auth.signUp({ name: "Asha", email: "asha@example.com", password: "long enough pw", acceptTerms: true }, ctx());
    expect(res.status).toBe("CHECK_EMAIL");
    const user = await s.repos.users.findByEmail("asha@example.com");
    expect(user?.role).toBe("USER");
    expect(user?.emailVerifiedAt).toBeNull();
    const workspace = await s.workspaces.primaryForUser(user!.id);
    expect(workspace.timezone).toBe("Asia/Kolkata");
    expect((await s.repos.plans.findById(workspace.planId))?.slug).toBe("free");
    expect(s.mailer.sent.at(-1)?.text).toMatch(/\/verify-email\?token=/);
  });

  it("can never create an admin: a role field is rejected", async () => {
    await expect(
      s.auth.signUp({ name: "Eve", email: "eve@example.com", password: "long enough pw", acceptTerms: true, role: "ADMIN" }, ctx()),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect(await UserModel.countDocuments({ role: "ADMIN" })).toBe(0);
  });

  it("returns the same response for an existing email and creates nothing", async () => {
    const input = { name: "Asha", email: "asha@example.com", password: "long enough pw", acceptTerms: true };
    const first = await s.auth.signUp(input, ctx());
    const second = await s.auth.signUp({ ...input, password: "another password" }, ctx("203.0.113.11"));
    expect(second).toEqual(first);
    expect(await UserModel.countDocuments()).toBe(1);
  });

  it("stores only an Argon2id hash", async () => {
    await s.auth.signUp({ name: "A", email: "hash@example.com", password: "long enough pw", acceptTerms: true }, ctx());
    const doc = await UserModel.findOne({ email: "hash@example.com" }).select("+passwordHash").lean();
    expect(doc?.passwordHash).toMatch(/^\$argon2id\$/);
  });
});

describe("verification and login", () => {
  const input = { name: "Ravi", email: "ravi@example.com", password: "long enough pw", acceptTerms: true };

  it("blocks login until the email is verified", async () => {
    await s.auth.signUp(input, ctx());
    await expect(s.auth.login({ email: input.email, password: input.password }, ctx())).rejects.toMatchObject({ code: "EMAIL_NOT_VERIFIED" });
    await s.auth.verifyEmail(tokenFromMail(s.mailer, "/verify-email"), ctx());
    const issued = await s.auth.login({ email: "RAVI@example.com", password: input.password }, ctx());
    expect(issued.token.length).toBeGreaterThan(40);
    expect((await s.auth.authenticate(issued.token))?.user.email).toBe(input.email);
  });

  it("verification links work once", async () => {
    await s.auth.signUp(input, ctx());
    const token = tokenFromMail(s.mailer, "/verify-email");
    await s.auth.verifyEmail(token, ctx());
    await expect(s.auth.verifyEmail(token, ctx())).rejects.toMatchObject({ code: "TOKEN_INVALID" });
  });

  it("gives the same error for an unknown email and a wrong password", async () => {
    await createVerifiedUser(s, { email: "known@example.com" });
    const unknown = await s.auth.login({ email: "nobody@example.com", password: "whatever pw" }, ctx()).catch((e: unknown) => e);
    const wrong = await s.auth.login({ email: "known@example.com", password: "wrong password" }, ctx()).catch((e: unknown) => e);
    expect(unknown).toMatchObject({ code: "INVALID_CREDENTIALS" });
    expect(wrong).toMatchObject({ code: "INVALID_CREDENTIALS", publicMessage: (unknown as { publicMessage: string }).publicMessage });
  });

  it("stores sessions hashed, and logout deletes them", async () => {
    const u = await createVerifiedUser(s);
    expect(await SessionModel.countDocuments({ tokenHash: u.token })).toBe(0);
    expect(await SessionModel.countDocuments({ tokenHash: hashToken(u.token) })).toBe(1);
    await s.auth.logout(u.token);
    expect(await s.auth.authenticate(u.token)).toBeNull();
  });

  it("rejects suspended users and their existing sessions", async () => {
    const u = await createVerifiedUser(s);
    await s.repos.adminUsers.setStatus(u.user.id, "SUSPENDED");
    expect(await s.auth.authenticate(u.token)).toBeNull();
    await expect(s.auth.login({ email: u.email, password: u.password }, ctx())).rejects.toMatchObject({ code: "ACCOUNT_SUSPENDED" });
  });

  it("expires sessions after 30 days", async () => {
    const u = await createVerifiedUser(s);
    s.clock.advance(31 * 24 * 60 * 60 * 1000);
    expect(await s.auth.authenticate(u.token)).toBeNull();
  });

  it("rate-limits repeated login attempts for one email", async () => {
    const u = await createVerifiedUser(s);
    for (let i = 0; i < 8; i++) {
      await s.auth.login({ email: u.email, password: "wrong password" }, ctx(`192.0.2.${i}`)).catch(() => undefined);
    }
    await expect(s.auth.login({ email: u.email, password: u.password }, ctx("192.0.2.99"))).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });
});

describe("password reset and change", () => {
  it("gives the same answer for unknown emails and sends nothing", async () => {
    const res = await s.auth.requestPasswordReset({ email: "nobody@example.com" }, ctx());
    expect(res.status).toBe("CHECK_EMAIL");
    expect(s.mailer.sent).toHaveLength(0);
  });

  it("resets once, signs out every session and invalidates older links", async () => {
    const u = await createVerifiedUser(s);
    await s.auth.requestPasswordReset({ email: u.email }, ctx());
    const older = tokenFromMail(s.mailer, "/reset-password");
    await s.auth.requestPasswordReset({ email: u.email }, ctx());
    const newer = tokenFromMail(s.mailer, "/reset-password");

    await expect(s.auth.resetPassword({ token: older, password: "brand new password", confirmPassword: "brand new password" }, ctx())).rejects.toMatchObject({
      code: "TOKEN_INVALID",
    });
    await s.auth.resetPassword({ token: newer, password: "brand new password", confirmPassword: "brand new password" }, ctx());
    expect(await s.auth.authenticate(u.token)).toBeNull();
    await expect(s.auth.resetPassword({ token: newer, password: "another password1", confirmPassword: "another password1" }, ctx())).rejects.toMatchObject({
      code: "TOKEN_INVALID",
    });
    await expect(s.auth.login({ email: u.email, password: u.password }, ctx())).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    await expect(s.auth.login({ email: u.email, password: "brand new password" }, ctx())).resolves.toBeTruthy();
  });

  it("expires reset links after an hour", async () => {
    const u = await createVerifiedUser(s);
    await s.auth.requestPasswordReset({ email: u.email }, ctx());
    const token = tokenFromMail(s.mailer, "/reset-password");
    s.clock.advance(61 * 60 * 1000);
    await expect(s.auth.resetPassword({ token, password: "brand new password", confirmPassword: "brand new password" }, ctx())).rejects.toMatchObject({
      code: "TOKEN_INVALID",
    });
    expect(await AuthTokenModel.countDocuments({ purpose: "PASSWORD_RESET", usedAt: null })).toBe(1);
  });

  it("changing the password keeps this session and signs out the others", async () => {
    const u = await createVerifiedUser(s);
    const other = await s.auth.login({ email: u.email, password: u.password }, ctx());
    await expect(
      s.auth.changePassword(u.user.id, u.sessionId, { currentPassword: "nope nope nope", newPassword: "fresh password 1", confirmPassword: "fresh password 1" }, ctx()),
    ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    await s.auth.changePassword(u.user.id, u.sessionId, { currentPassword: u.password, newPassword: "fresh password 1", confirmPassword: "fresh password 1" }, ctx());
    expect(await s.auth.authenticate(u.token)).not.toBeNull();
    expect(await s.auth.authenticate(other.token)).toBeNull();
  });
});

describe("sessions", () => {
  it("lists and revokes the user's own sessions only", async () => {
    const a = await createVerifiedUser(s);
    const b = await createVerifiedUser(s);
    const second = await s.auth.login({ email: a.email, password: a.password }, ctx());
    const list = await s.auth.listSessions(a.user.id, a.sessionId);
    expect(list).toHaveLength(2);
    expect(list.filter((x) => x.current)).toHaveLength(1);

    // B cannot revoke A's session by id.
    const target = list.find((x) => !x.current)!;
    await expect(s.auth.revokeSession(b.user.id, target.id, ctx())).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await s.auth.authenticate(second.token)).not.toBeNull();

    await s.auth.revokeSession(a.user.id, target.id, ctx());
    expect(await s.auth.authenticate(second.token)).toBeNull();
  });
});
