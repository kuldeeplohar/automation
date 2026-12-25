import { logger } from "@/shared/logger";
import type { TxOptions } from "@/shared/db/unit-of-work";
import type { NewAuditLog } from "../domain/audit-log";
import type { AuditLogRepository } from "../repositories/audit-log.repository";

export class AuditService {
  constructor(private readonly repo: AuditLogRepository) {}

  /** Inside a transaction a failure aborts the whole write; outside, audit failures are logged, not thrown. */
  async record(entry: Partial<NewAuditLog> & Pick<NewAuditLog, "action">, opts?: TxOptions): Promise<void> {
    const full: NewAuditLog = {
      actorId: entry.actorId ?? null,
      workspaceId: entry.workspaceId ?? null,
      action: entry.action,
      target: entry.target ?? null,
      ip: entry.ip ?? null,
      metadata: entry.metadata ?? {},
    };
    if (opts?.tx) {
      await this.repo.record(full, opts);
      return;
    }
    try {
      await this.repo.record(full);
    } catch (err) {
      logger.error({ err, action: entry.action }, "Failed to write audit log");
    }
  }
}
