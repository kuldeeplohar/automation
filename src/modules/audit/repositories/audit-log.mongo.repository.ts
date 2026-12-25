import { toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import { clampLimit, decodeCursor, toPage, type Page, type PageRequest } from "@/shared/pagination";
import type { AuditLog, NewAuditLog } from "../domain/audit-log";
import { AuditLogModel, type AuditLogDoc } from "./audit-log.model";
import type { AdminAuditLogRepository, AuditLogRepository } from "./audit-log.repository";

function toAuditLog(doc: AuditLogDoc): AuditLog {
  return {
    id: doc._id.toHexString(),
    actorId: doc.actorId ? doc.actorId.toHexString() : null,
    workspaceId: doc.workspaceId ? doc.workspaceId.toHexString() : null,
    action: doc.action,
    target: doc.target ? { type: doc.target.type, id: doc.target.id } : null,
    ip: doc.ip ?? null,
    metadata: doc.metadata ?? {},
    createdAt: doc.createdAt,
  };
}

function cursorFilter(raw: string | null | undefined): Record<string, unknown> | null {
  const cursor = decodeCursor(raw);
  if (!cursor || typeof cursor.v !== "string") return null;
  const at = new Date(cursor.v);
  return { $or: [{ createdAt: { $lt: at } }, { createdAt: at, _id: { $lt: toObjectId(cursor.id) } }] };
}

async function listPage(query: Record<string, unknown>, page: PageRequest): Promise<Page<AuditLog>> {
  const limit = clampLimit(page.limit);
  const cf = cursorFilter(page.cursor);
  const rows = await AuditLogModel.find(cf ? { $and: [query, cf] } : query)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .lean<AuditLogDoc[]>();
  return toPage(rows.map(toAuditLog), limit, (l) => ({ v: l.createdAt.toISOString(), id: l.id }));
}

export class MongoAuditLogRepository implements AuditLogRepository {
  async record(entry: NewAuditLog, opts?: TxOptions): Promise<void> {
    await AuditLogModel.create(
      [
        {
          actorId: toObjectId(entry.actorId),
          workspaceId: toObjectId(entry.workspaceId),
          action: entry.action,
          target: entry.target,
          ip: entry.ip,
          metadata: entry.metadata,
        },
      ],
      sessionOpts(opts),
    );
  }

  async listForWorkspace(workspaceId: string, page: PageRequest): Promise<Page<AuditLog>> {
    const ws = toObjectId(workspaceId);
    if (!ws) return { items: [], nextCursor: null };
    return listPage({ workspaceId: ws }, page);
  }

  async exportForWorkspace(workspaceId: string, max: number): Promise<AuditLog[]> {
    const ws = toObjectId(workspaceId);
    if (!ws) return [];
    const rows = await AuditLogModel.find({ workspaceId: ws }).sort({ createdAt: -1 }).limit(max).lean<AuditLogDoc[]>();
    return rows.map(toAuditLog);
  }

  async deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void> {
    const ws = toObjectId(workspaceId);
    if (!ws) return;
    await AuditLogModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
  }
}

export class MongoAdminAuditLogRepository implements AdminAuditLogRepository {
  list(filter: { action?: string; actorId?: string; workspaceId?: string }, page: PageRequest): Promise<Page<AuditLog>> {
    const query: Record<string, unknown> = {};
    if (filter.action) query.action = filter.action;
    if (filter.actorId) query.actorId = toObjectId(filter.actorId);
    if (filter.workspaceId) query.workspaceId = toObjectId(filter.workspaceId);
    return listPage(query, page);
  }
}
