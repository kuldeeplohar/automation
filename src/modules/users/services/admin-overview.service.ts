import { assertAdmin, type Actor } from "@/modules/auth/domain/actor";
import type { AdminAuditLogRepository } from "@/modules/audit/repositories/audit-log.repository";
import type { Clock } from "@/shared/clock";
import type { AdminUserRepository } from "../repositories/admin-user.repository";

export class AdminOverviewService {
  constructor(
    private readonly users: AdminUserRepository,
    private readonly auditLogs: AdminAuditLogRepository,
    private readonly clock: Clock,
  ) {}

  async overview(actor: Actor) {
    assertAdmin(actor);
    const weekAgo = new Date(this.clock.now().getTime() - 7 * 24 * 60 * 60 * 1000);
    const [byStatus, newThisWeek, recentAudit, recentUsers] = await Promise.all([
      this.users.countByStatus(),
      this.users.countCreatedSince(weekAgo),
      this.auditLogs.list({}, { limit: 10 }),
      this.users.list({}, { limit: 5 }),
    ]);
    return {
      users: { active: byStatus.ACTIVE, suspended: byStatus.SUSPENDED, newThisWeek },
      recentAudit: recentAudit.items,
      recentUsers: recentUsers.items.map((u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, status: u.status, createdAt: u.createdAt })),
    };
  }
}
