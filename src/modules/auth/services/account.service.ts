import type { Clock } from "@/shared/clock";
import type { PasswordHasher } from "@/shared/crypto/password";
import type { TxContext, UnitOfWork } from "@/shared/db/unit-of-work";
import { ForbiddenError, InvalidCredentialsError, NotFoundError } from "@/shared/errors";
import { RATE_LIMITS, type RateLimiter } from "@/shared/rate-limit/rate-limiter";
import { parseInput } from "@/shared/validation/zod";
import type { AuditService } from "@/modules/audit/services/audit.service";
import type { User } from "@/modules/users/domain/user";
import type { UserRepository } from "@/modules/users/repositories/user.repository";
import type { WorkspaceRepository } from "@/modules/users/repositories/workspace.repository";
import type { RequestContext } from "../domain/request-context";
import { deleteAccountSchema, profileSchema } from "../schemas/auth.schemas";
import type { AuthTokenRepository } from "../repositories/auth-token.repository";
import type { SessionRepository } from "../repositories/session.repository";

/** Each module that stores workspace data registers one purger, so deletion stays complete as modules are added. */
export interface TenantDataPurger {
  readonly name: string;
  purgeWorkspace(workspaceId: string, tx: TxContext): Promise<void>;
}

/** Each module that stores workspace data registers one exporter. Exporters must never include secrets. */
export interface TenantDataExporter {
  readonly name: string;
  exportWorkspace(workspaceId: string): Promise<unknown>;
}

export interface AccountServiceDeps {
  users: UserRepository;
  workspaces: WorkspaceRepository;
  sessions: SessionRepository;
  authTokens: AuthTokenRepository;
  hasher: PasswordHasher;
  uow: UnitOfWork;
  audit: AuditService;
  rateLimiter: RateLimiter;
  clock: Clock;
  purgers: TenantDataPurger[];
  exporters: TenantDataExporter[];
  /** Non-transactional clean-up after the database commit (e.g. stored media files). */
  afterPurge?: Array<(workspaceId: string) => Promise<void>>;
}

export class AccountService {
  constructor(private readonly d: AccountServiceDeps) {}

  async updateProfile(userId: string, input: unknown, ctx: RequestContext): Promise<User> {
    const data = parseInput(profileSchema, input);
    const user = await this.d.users.updateProfile(userId, data);
    if (!user) throw new NotFoundError();
    await this.d.audit.record({ actorId: userId, action: "account.profile_updated", target: { type: "user", id: userId }, ip: ctx.ip });
    return user;
  }

  /** Permanently deletes the user, their workspaces and all workspace data, in one transaction. */
  async deleteAccount(userId: string, input: unknown, ctx: RequestContext): Promise<void> {
    const data = parseInput(deleteAccountSchema, input);
    await this.d.rateLimiter.consume([{ rule: RATE_LIMITS.accountDangerUser, subject: userId }]);
    const user = await this.d.users.findByIdWithPassword(userId);
    if (!user) throw new NotFoundError();
    if (!(await this.d.hasher.verify(user.passwordHash, data.password))) {
      throw new InvalidCredentialsError("Your password is incorrect.");
    }
    if (user.role === "ADMIN" && (await this.d.users.countActiveAdmins()) <= 1) {
      throw new ForbiddenError("You are the only admin. Create another admin before deleting this account.");
    }

    const deletedWorkspaces = await this.d.uow.run(async (tx) => {
      const workspaceIds = await this.d.workspaces.deleteAllForOwner(userId, { tx });
      for (const workspaceId of workspaceIds) {
        for (const purger of this.d.purgers) await purger.purgeWorkspace(workspaceId, tx);
      }
      await this.d.sessions.deleteAllForUser(userId, undefined, { tx });
      await this.d.authTokens.deleteAllForUser(userId, { tx });
      await this.d.users.delete(userId, { tx });
      // Kept for security records; contains no personal data beyond the id.
      await this.d.audit.record(
        { actorId: userId, action: "account.deleted", target: { type: "user", id: userId }, ip: ctx.ip, metadata: { workspaces: workspaceIds.length } },
        { tx },
      );
      return workspaceIds;
    });
    for (const workspaceId of deletedWorkspaces) {
      for (const hook of this.d.afterPurge ?? []) await hook(workspaceId).catch(() => undefined);
    }
  }

  /** A JSON export of everything stored about the user. Secrets and password hashes are never included. */
  async exportData(userId: string, ctx: RequestContext): Promise<Record<string, unknown>> {
    await this.d.rateLimiter.consume([{ rule: RATE_LIMITS.exportUser, subject: userId }]);
    const user = await this.d.users.findById(userId);
    if (!user) throw new NotFoundError();
    const workspaces = await this.d.workspaces.listForOwner(userId);
    const sessions = await this.d.sessions.listForUser(userId, this.d.clock.now());

    const workspaceData = [];
    for (const workspace of workspaces) {
      const modules: Record<string, unknown> = {};
      for (const exporter of this.d.exporters) modules[exporter.name] = await exporter.exportWorkspace(workspace.id);
      workspaceData.push({ ...workspace, data: modules });
    }

    await this.d.audit.record({ actorId: userId, action: "account.exported", target: { type: "user", id: userId }, ip: ctx.ip });
    return {
      exportedAt: this.d.clock.now().toISOString(),
      format: "meta-automation-panel/export@1",
      user,
      sessions: sessions.map(({ id, userAgent, ip, createdAt, lastSeenAt, expiresAt }) => ({ id, userAgent, ip, createdAt, lastSeenAt, expiresAt })),
      workspaces: workspaceData,
    };
  }
}
