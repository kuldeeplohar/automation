import { mongo } from "mongoose";
import { toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import type { UsageCounter, UsageMetric } from "../domain/plan";
import { UsageCounterModel, type UsageCounterDoc } from "./usage-counter.model";
import type { UsageCounterRepository } from "./usage-counter.repository";

function isDuplicateKey(err: unknown): boolean {
  return err instanceof mongo.MongoServerError && err.code === 11000;
}

export class MongoUsageCounterRepository implements UsageCounterRepository {
  async reserve(
    workspaceId: string,
    metric: UsageMetric,
    period: string,
    amount: number,
    limit: number | null,
    opts?: TxOptions,
  ): Promise<number | null> {
    const ws = toObjectId(workspaceId);
    if (!ws) throw new Error("Invalid workspace id");
    if (!Number.isInteger(amount) || amount <= 0) throw new Error("Amount must be a positive integer");
    if (limit !== null && amount > limit) return null;

    const filter: Record<string, unknown> = { workspaceId: ws, metric, period };
    if (limit !== null) filter.used = { $lte: limit - amount };

    // With a limit, a full counter does not match the filter, so the upsert
    // tries to insert a duplicate and fails with E11000: that means "over limit".
    // One retry covers the race where two first-time reservations insert at once.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const doc = await UsageCounterModel.findOneAndUpdate(
          filter,
          { $inc: { used: amount } },
          { ...sessionOpts(opts), upsert: true, returnDocument: "after", lean: true },
        );
        return doc?.used ?? amount;
      } catch (err) {
        if (!isDuplicateKey(err)) throw err;
        if (limit === null && attempt === 0) continue;
        if (attempt === 1) return null;
      }
    }
    return null;
  }

  async release(workspaceId: string, metric: UsageMetric, period: string, amount: number, opts?: TxOptions): Promise<void> {
    const ws = toObjectId(workspaceId);
    if (!ws || amount <= 0) return;
    await UsageCounterModel.updateOne(
      { workspaceId: ws, metric, period },
      [{ $set: { used: { $max: [0, { $subtract: ["$used", amount] }] } } }],
      { ...sessionOpts(opts), updatePipeline: true },
    );
  }

  async listForWorkspace(workspaceId: string, period?: string): Promise<UsageCounter[]> {
    const ws = toObjectId(workspaceId);
    if (!ws) return [];
    const docs = await UsageCounterModel.find({ workspaceId: ws, ...(period ? { period } : {}) })
      .sort({ period: -1, metric: 1 })
      .lean<UsageCounterDoc[]>();
    return docs.map((d) => ({ workspaceId: d.workspaceId.toHexString(), metric: d.metric, period: d.period, used: d.used }));
  }

  async deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void> {
    const ws = toObjectId(workspaceId);
    if (!ws) return;
    await UsageCounterModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
  }
}
