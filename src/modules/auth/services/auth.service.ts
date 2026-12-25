import type { Clock } from "@/shared/clock";
import type { PasswordHasher } from "@/shared/crypto/password";
import { hashToken, randomToken } from "@/shared/crypto/tokens";
import type { UnitOfWork } from "@/shared/db/unit-of-work";
import {
  AccountSuspendedError,
  ConfigurationError,
  EmailNotVerifiedError,
  InvalidCredentialsError,
  NotFoundError,
  TokenInvalidError,
} from "@/shared/errors";
import { logger } from "@/shared/logger";
import { RATE_LIMITS, type RateLimiter } from "@/shared/rate-limit/rate-limiter";
import { parseInput } from "@/shared/validation/zod";
import type { Mailer } from "@/integrations/mail/mailer";
import { passwordChangedMessage, resetPasswordMessage, verifyEmailMessage } from "@/integrations/mail/templates";
import type { AuditService } from "@/modules/audit/services/audit.service";
import type { PlanRepository } from "@/modules/plans/repositories/plan.repository";
import type { User } from "@/modules/users/domain/user";
import type { UserRepository } from "@/modules/users/repositories/user.repository";
import type { WorkspaceRepository } from "@/modules/users/repositories/workspace.repository";
import type { RequestContext } from "../domain/request-context";
import { SESSION_TOUCH_INTERVAL_MS, SESSION_TTL_MS, TOKEN_TTL_MS, type AuthTokenPurpose, type Session } from "../domain/session";
import {
  changePasswordSchema,
  emailOnlySchema,
  loginSchema,
  resetPasswordSchema,
  signUpSchema,
  tokenSchema,
} from "../schemas/auth.schemas";
import type { AuthTokenRepository } from "../repositories/auth-token.repository";
import type { SessionRepository } from "../repositories/session.repository";

export interface AuthServiceDeps {
  users: UserRepository;
  workspaces: WorkspaceRepository;
  plans: PlanRepository;
  sessions: SessionRepository;
  authTokens: AuthTokenRepository;
  hasher: PasswordHasher;
  mailer: Mailer;
  uow: UnitOfWork;
  audit: AuditService;
  rateLimiter: RateLimiter;
  clock: Clock;
  config: { appUrl: string; appName: string };
}

export interface IssuedSession {
  token: string;
  expiresAt: Date;
  user: User;
}

export interface AuthenticatedSession {
  user: User;
  session: Session;
}

function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && (err as { code: unknown }).code === 11000;
}

/**
 * Sign-up, verification, login, sessions and passwords.
 *
 * Responses never reveal whether an email is registered: sign-up, resend and
 * forgotten-password requests return the same result either way.
 */
export class AuthService {
  constructor(private readonly d: AuthServiceDeps) {}

  async signUp(input: unknown, ctx: RequestContext): Promise<{ status: "CHECK_EMAIL" }> {
    const data = parseInput(signUpSchema, input);
    await this.d.rateLimiter.consume([{ rule: RATE_LIMITS.signupIp, subject: ctx.ip }]);

    const existing = await this.d.users.findByEmail(data.email);
    if (existing) {
      // Same response as a new sign-up. Tell the real owner instead.
      if (!existing.emailVerifiedAt) await this.sendVerification(existing);
      return { status: "CHECK_EMAIL" };
    }

    const plan = await this.d.plans.findDefault();
    if (!plan) throw new ConfigurationError("Sign-up is not available yet: no default plan exists. Run `npm run db:migrate`.");
    const passwordHash = await this.d.hasher.hash(data.password);

    let user: User;
    try {
      user = await this.d.uow.run(async (tx) => {
        // The role is fixed here; sign-up can never create an admin.
        const created = await this.d.users.create({ email: data.email, name: data.name, passwordHash, role: "USER" }, { tx });
        const workspace = await this.d.workspaces.create({ ownerId: created.id, name: `${data.name}'s workspace`, planId: plan.id }, { tx });
        await this.d.audit.record(
          { actorId: created.id, workspaceId: workspace.id, action: "auth.signup", target: { type: "user", id: created.id }, ip: ctx.ip },
          { tx },
        );
        return created;
      });
    } catch (err) {
      if (isDuplicateKeyError(err)) return { status: "CHECK_EMAIL" };
      throw err;
    }

    await this.sendVerification(user);
    return { status: "CHECK_EMAIL" };
  }

  async verifyEmail(rawToken: unknown, ctx: RequestContext): Promise<void> {
    const token = tokenSchema.safeParse(rawToken);
    if (!token.success) throw new TokenInvalidError();
    const now = this.d.clock.now();
    await this.d.uow.run(async (tx) => {
      const userId = await this.d.authTokens.consume(hashToken(token.data), "EMAIL_VERIFY", now, { tx });
      if (!userId) throw new TokenInvalidError();
      await this.d.users.markEmailVerified(userId, now, { tx });
      await this.d.audit.record({ actorId: userId, action: "auth.email_verified", target: { type: "user", id: userId }, ip: ctx.ip }, { tx });
    });
  }

  async resendVerification(input: unknown, ctx: RequestContext): Promise<{ status: "CHECK_EMAIL" }> {
    const { email } = parseInput(emailOnlySchema, input);
    await this.d.rateLimiter.consume([
      { rule: RATE_LIMITS.resetIp, subject: ctx.ip },
      { rule: RATE_LIMITS.verifyResendUser, subject: email },
    ]);
    const user = await this.d.users.findByEmail(email);
    if (user && !user.emailVerifiedAt && user.status === "ACTIVE") await this.sendVerification(user);
    return { status: "CHECK_EMAIL" };
  }

  async login(input: unknown, ctx: RequestContext): Promise<IssuedSession> {
    const data = parseInput(loginSchema, input);
    await this.d.rateLimiter.consume([
      { rule: RATE_LIMITS.loginIp, subject: ctx.ip },
      { rule: RATE_LIMITS.loginEmail, subject: data.email },
    ]);

    const user = await this.d.users.findByEmailWithPassword(data.email);
    if (!user) {
      await this.d.hasher.verifyDummy(data.password);
      throw new InvalidCredentialsError();
    }
    const valid = await this.d.hasher.verify(user.passwordHash, data.password);
    if (!valid) {
      await this.d.audit.record({ actorId: user.id, action: "auth.login_failed", target: { type: "user", id: user.id }, ip: ctx.ip });
      throw new InvalidCredentialsError();
    }
    // Only reached with the correct password, so these do not leak account existence.
    if (user.status !== "ACTIVE") throw new AccountSuspendedError();
    if (!user.emailVerifiedAt) throw new EmailNotVerifiedError();

    const issued = await this.issueSession(user.id, ctx);
    await this.d.rateLimiter.reset(RATE_LIMITS.loginEmail, data.email);
    await this.d.audit.record({ actorId: user.id, action: "auth.login", target: { type: "session", id: issued.sessionId }, ip: ctx.ip });
    const { passwordHash: _omit, ...publicUser } = user;
    return { token: issued.token, expiresAt: issued.expiresAt, user: publicUser };
  }

  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    await this.d.sessions.deleteByTokenHash(hashToken(rawToken));
  }

  /** Resolve a session cookie. Returns null for unknown, expired, suspended or unverified. */
  async authenticate(rawToken: string | undefined): Promise<AuthenticatedSession | null> {
    if (!rawToken || rawToken.length > 200) return null;
    const now = this.d.clock.now();
    const session = await this.d.sessions.findActiveByTokenHash(hashToken(rawToken), now);
    if (!session) return null;
    const user = await this.d.users.findById(session.userId);
    if (!user || user.status !== "ACTIVE" || !user.emailVerifiedAt) return null;
    if (now.getTime() - session.lastSeenAt.getTime() > SESSION_TOUCH_INTERVAL_MS) {
      await this.d.sessions.touch(session.id, user.id, now);
    }
    return { user, session };
  }

  async requestPasswordReset(input: unknown, ctx: RequestContext): Promise<{ status: "CHECK_EMAIL" }> {
    const { email } = parseInput(emailOnlySchema, input);
    await this.d.rateLimiter.consume([
      { rule: RATE_LIMITS.resetIp, subject: ctx.ip },
      { rule: RATE_LIMITS.resetEmail, subject: email },
    ]);
    const user = await this.d.users.findByEmail(email);
    if (user && user.status === "ACTIVE") {
      const token = await this.createToken(user.id, "PASSWORD_RESET");
      await this.safeSend(resetPasswordMessage(user.email, this.d.config.appName, `${this.d.config.appUrl}/reset-password?token=${token}`));
      await this.d.audit.record({ actorId: user.id, action: "auth.password_reset_requested", target: { type: "user", id: user.id }, ip: ctx.ip });
    }
    return { status: "CHECK_EMAIL" };
  }

  async resetPassword(input: unknown, ctx: RequestContext): Promise<void> {
    const data = parseInput(resetPasswordSchema, input);
    await this.d.rateLimiter.consume([{ rule: RATE_LIMITS.resetIp, subject: ctx.ip }]);
    const passwordHash = await this.d.hasher.hash(data.password);
    const now = this.d.clock.now();
    const user = await this.d.uow.run(async (tx) => {
      const userId = await this.d.authTokens.consume(hashToken(data.token), "PASSWORD_RESET", now, { tx });
      if (!userId) throw new TokenInvalidError();
      const found = await this.d.users.findById(userId, { tx });
      if (!found || found.status !== "ACTIVE") throw new TokenInvalidError();
      await this.d.users.updatePassword(userId, passwordHash, now, { tx });
      await this.d.authTokens.invalidateForUser(userId, "PASSWORD_RESET", now, { tx });
      await this.d.sessions.deleteAllForUser(userId, undefined, { tx });
      // Proving control of the inbox also verifies it.
      await this.d.users.markEmailVerified(userId, now, { tx });
      await this.d.audit.record({ actorId: userId, action: "auth.password_reset", target: { type: "user", id: userId }, ip: ctx.ip }, { tx });
      return found;
    });
    await this.safeSend(passwordChangedMessage(user.email, this.d.config.appName, `${this.d.config.appUrl}/forgot-password`));
  }

  async changePassword(userId: string, currentSessionId: string, input: unknown, ctx: RequestContext): Promise<void> {
    const data = parseInput(changePasswordSchema, input);
    await this.d.rateLimiter.consume([{ rule: RATE_LIMITS.passwordChangeUser, subject: userId }]);
    const user = await this.d.users.findByIdWithPassword(userId);
    if (!user) throw new NotFoundError();
    if (!(await this.d.hasher.verify(user.passwordHash, data.currentPassword))) {
      throw new InvalidCredentialsError("Your current password is incorrect.");
    }
    const passwordHash = await this.d.hasher.hash(data.newPassword);
    const now = this.d.clock.now();
    await this.d.uow.run(async (tx) => {
      await this.d.users.updatePassword(userId, passwordHash, now, { tx });
      await this.d.sessions.deleteAllForUser(userId, currentSessionId, { tx });
      await this.d.authTokens.invalidateForUser(userId, "PASSWORD_RESET", now, { tx });
      await this.d.audit.record({ actorId: userId, action: "auth.password_changed", target: { type: "user", id: userId }, ip: ctx.ip }, { tx });
    });
    await this.safeSend(passwordChangedMessage(user.email, this.d.config.appName, `${this.d.config.appUrl}/app/settings`));
  }

  async listSessions(userId: string, currentSessionId: string): Promise<Array<Session & { current: boolean }>> {
    const sessions = await this.d.sessions.listForUser(userId, this.d.clock.now());
    return sessions.map((s) => ({ ...s, current: s.id === currentSessionId }));
  }

  async revokeSession(userId: string, sessionId: string, ctx: RequestContext): Promise<void> {
    const deleted = await this.d.sessions.deleteForUser(sessionId, userId);
    if (!deleted) throw new NotFoundError("That session no longer exists.");
    await this.d.audit.record({ actorId: userId, action: "auth.session_revoked", target: { type: "session", id: sessionId }, ip: ctx.ip });
  }

  async revokeOtherSessions(userId: string, currentSessionId: string, ctx: RequestContext): Promise<number> {
    const count = await this.d.sessions.deleteAllForUser(userId, currentSessionId);
    await this.d.audit.record({ actorId: userId, action: "auth.sessions_revoked", metadata: { count }, ip: ctx.ip });
    return count;
  }

  private async issueSession(userId: string, ctx: RequestContext): Promise<{ token: string; expiresAt: Date; sessionId: string }> {
    const token = randomToken(32);
    const expiresAt = new Date(this.d.clock.now().getTime() + SESSION_TTL_MS);
    const session = await this.d.sessions.create({ userId, tokenHash: hashToken(token), userAgent: ctx.userAgent, ip: ctx.ip, expiresAt });
    return { token, expiresAt, sessionId: session.id };
  }

  private async createToken(userId: string, purpose: AuthTokenPurpose): Promise<string> {
    const now = this.d.clock.now();
    const token = randomToken(32);
    await this.d.uow.run(async (tx) => {
      await this.d.authTokens.invalidateForUser(userId, purpose, now, { tx });
      await this.d.authTokens.create({ userId, purpose, tokenHash: hashToken(token), expiresAt: new Date(now.getTime() + TOKEN_TTL_MS[purpose]) }, { tx });
    });
    return token;
  }

  private async sendVerification(user: User): Promise<void> {
    const token = await this.createToken(user.id, "EMAIL_VERIFY");
    await this.safeSend(verifyEmailMessage(user.email, this.d.config.appName, `${this.d.config.appUrl}/verify-email?token=${token}`));
  }

  /** Mail failures are logged (without the message) and do not change the public response. */
  private async safeSend(message: Parameters<Mailer["send"]>[0]): Promise<void> {
    try {
      await this.d.mailer.send(message);
    } catch (err) {
      logger.error({ err, subject: message.subject }, "Failed to send email");
    }
  }
}
