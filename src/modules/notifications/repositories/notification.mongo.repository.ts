import { mustObjectId, toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import { clampLimit, decodeCursor, toPage, type Page, type PageRequest } from "@/shared/pagination";
import type { NewNotification, Notification } from "../domain/notification";
import { NotificationModel, type NotificationDoc } from "./notification.model";
import type { NotificationRepository } from "./notification.repository";

function toNotification(doc: NotificationDoc): Notification {
  return {
    id: doc._id.toHexString(),
    workspaceId: doc.workspaceId.toHexString(),
    type: doc.type,
    title: doc.title,
    body: doc.body,
    link: doc.link ?? null,
    readAt: doc.readAt ?? null,
    createdAt: doc.createdAt,
  };
}

export class MongoNotificationRepository implements NotificationRepository {
  async create(input: NewNotification, opts?: TxOptions): Promise<Notification> {
    const [doc] = await NotificationModel.create([{ ...input, workspaceId: mustObjectId(input.workspaceId) }], sessionOpts(opts));
    return toNotification(doc!.toObject());
  }

  async listForWorkspace(workspaceId: string, page: PageRequest): Promise<Page<Notification>> {
    const ws = toObjectId(workspaceId);
    if (!ws) return { items: [], nextCursor: null };
    const limit = clampLimit(page.limit);
    const query: Record<string, unknown> = { workspaceId: ws };
    const cursor = decodeCursor(page.cursor);
    if (cursor && typeof cursor.v === "string") {
      const at = new Date(cursor.v);
      query.$or = [{ createdAt: { $lt: at } }, { createdAt: at, _id: { $lt: toObjectId(cursor.id) } }];
    }
    const rows = await NotificationModel.find(query).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).lean<NotificationDoc[]>();
    return toPage(rows.map(toNotification), limit, (n) => ({ v: n.createdAt.toISOString(), id: n.id }));
  }

  countUnread(workspaceId: string): Promise<number> {
    const ws = toObjectId(workspaceId);
    if (!ws) return Promise.resolve(0);
    return NotificationModel.countDocuments({ workspaceId: ws, readAt: null });
  }

  async markRead(workspaceId: string, ids: string[] | "all", at: Date): Promise<void> {
    const ws = toObjectId(workspaceId);
    if (!ws) return;
    const filter: Record<string, unknown> = { workspaceId: ws, readAt: null };
    if (ids !== "all") filter._id = { $in: ids.map(toObjectId).filter(Boolean) };
    await NotificationModel.updateMany(filter, { $set: { readAt: at } });
  }

  async deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void> {
    const ws = toObjectId(workspaceId);
    if (!ws) return;
    await NotificationModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
  }
}
