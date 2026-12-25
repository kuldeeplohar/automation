import { mongo } from "mongoose";
import { mustObjectId, toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import { WebhookEventModel, type WebhookEventDoc } from "./webhook-event.model";
import type { StoredWebhookEvent, WebhookEventRepository } from "./webhook-event.repository";

const toStored = (d: WebhookEventDoc): StoredWebhookEvent => ({
  id: d._id.toHexString(),
  dedupeKey: d.dedupeKey,
  connectionId: d.connectionId.toHexString(),
  workspaceId: d.workspaceId.toHexString(),
  accountId: d.accountId.toHexString(),
  event: { ...d.event, timestamp: new Date(d.event.timestamp) },
  status: d.status,
  receivedAt: d.receivedAt,
});

export class MongoWebhookEventRepository implements WebhookEventRepository {
  async insert(input: Omit<StoredWebhookEvent, "id" | "status">) {
    try {
      const doc = await WebhookEventModel.create({
        ...input,
        connectionId: mustObjectId(input.connectionId),
        workspaceId: mustObjectId(input.workspaceId),
        accountId: mustObjectId(input.accountId),
      });
      return toStored(doc.toObject());
    } catch (err) {
      if (err instanceof mongo.MongoServerError && err.code === 11000) return null;
      throw err;
    }
  }

  async findById(id: string) {
    const oid = toObjectId(id);
    if (!oid) return null;
    const d = await WebhookEventModel.findById(oid).lean<WebhookEventDoc>();
    return d ? toStored(d) : null;
  }

  async markDone(id: string, status: "PROCESSED" | "IGNORED" | "FAILED", note: string | null, at: Date) {
    const oid = toObjectId(id);
    if (oid) await WebhookEventModel.updateOne({ _id: oid }, { $set: { status, note, processedAt: at } });
  }

  async health(since: Date) {
    const rows = await WebhookEventModel.aggregate<{ _id: string; n: number }>([{ $match: { receivedAt: { $gte: since } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]);
    return Object.fromEntries(rows.map((r) => [r._id, r.n]));
  }

  async deleteForWorkspace(workspaceId: string, opts?: TxOptions) {
    const ws = toObjectId(workspaceId);
    if (ws) await WebhookEventModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
  }
}
