import type { TxOptions } from "@/shared/db/unit-of-work";
import type { Page, PageRequest } from "@/shared/pagination";
import type { AuditLog, NewAuditLog } from "../domain/audit-log";

export interface AuditLogRepository {
  record(entry: NewAuditLog, opts?: TxOptions): Promise<void>;
  listForWorkspace(workspaceId: string, page: PageRequest): Promise<Page<AuditLog>>;
  exportForWorkspace(workspaceId: string, max: number): Promise<AuditLog[]>;
  deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void>;
}

/** Admin-only, cross-tenant read access. */
export interface AdminAuditLogRepository {
  list(filter: { action?: string; actorId?: string; workspaceId?: string }, page: PageRequest): Promise<Page<AuditLog>>;
}
