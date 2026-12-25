import { mustObjectId, toObjectId } from "@/shared/db/ids";
import { RunModel } from "@/modules/automations/repositories/automation.model";
import { MessageModel } from "@/modules/inbox/repositories/inbox.model";
import { PostTargetModel } from "@/modules/posts/repositories/post.model";
import type { DailyPosts } from "../domain/analytics";
import { AnalyticsSnapshotModel, type SnapshotDoc } from "./analytics.model";
import type { AnalyticsRepository } from "./analytics.repository";

/** Targets that finished in [from, to]: published at, or failed at (domain times, not storage times). */
const finishedIn = (from: Date, to: Date) => ({
  $or: [
    { status: "PUBLISHED", publishedAt: { $gte: from, $lte: to } },
    { status: { $in: ["FAILED", "NEEDS_REVIEW"] }, "lastError.at": { $gte: from, $lte: to } },
  ],
});

export class MongoAnalyticsRepository implements AnalyticsRepository {
  async postsByDay(workspaceId: string, from: Date, to: Date, timezone: string): Promise<DailyPosts[]> {
    const ws = toObjectId(workspaceId);
    if (!ws) return [];
    const rows = await PostTargetModel.aggregate<{ _id: { day: string; platform: string; status: string }; n: number }>([
      { $match: { workspaceId: ws, status: { $in: ["PUBLISHED", "FAILED"] }, ...finishedIn(from, to) } },
      { $group: { _id: { day: { $dateToString: { format: "%Y-%m-%d", date: { $ifNull: ["$publishedAt", "$lastError.at"] }, timezone } }, platform: "$platform", status: "$status" }, n: { $sum: 1 } } },
    ]);
    const map = new Map<string, DailyPosts>();
    for (const r of rows) {
      const d = map.get(r._id.day) ?? { day: r._id.day, facebook: 0, instagram: 0, failed: 0 };
      if (r._id.status === "FAILED") d.failed += r.n;
      else if (r._id.platform === "FACEBOOK") d.facebook += r.n;
      else d.instagram += r.n;
      map.set(r._id.day, d);
    }
    return [...map.values()].sort((a, b) => a.day.localeCompare(b.day));
  }

  async postTotals(workspaceId: string, from: Date, to: Date) {
    const ws = toObjectId(workspaceId);
    if (!ws) return { published: 0, failed: 0, needsReview: 0 };
    const rows = await PostTargetModel.aggregate<{ _id: string; n: number }>([
      { $match: { workspaceId: ws, ...finishedIn(from, to) } },
      { $group: { _id: "$status", n: { $sum: 1 } } },
    ]);
    const get = (s: string) => rows.find((r) => r._id === s)?.n ?? 0;
    return { published: get("PUBLISHED"), failed: get("FAILED"), needsReview: get("NEEDS_REVIEW") };
  }

  async messageTotals(workspaceId: string, from: Date, to: Date) {
    const ws = toObjectId(workspaceId);
    if (!ws) return { inbound: 0, outbound: 0, automated: 0, comments: 0 };
    const rows = await MessageModel.aggregate<{ _id: { d: string; k: string; s: string }; n: number }>([
      { $match: { workspaceId: ws, createdAt: { $gte: from, $lt: to } } },
      { $group: { _id: { d: "$direction", k: "$kind", s: "$sentBy" }, n: { $sum: 1 } } },
    ]);
    let inbound = 0;
    let outbound = 0;
    let automated = 0;
    let comments = 0;
    for (const r of rows) {
      if (r._id.k === "COMMENT") comments += r.n;
      else if (r._id.d === "IN") inbound += r.n;
      else {
        outbound += r.n;
        if (r._id.s === "AUTOMATION") automated += r.n;
      }
    }
    return { inbound, outbound, automated, comments };
  }

  async automationTotals(workspaceId: string, from: Date, to: Date) {
    const ws = toObjectId(workspaceId);
    if (!ws) return { fired: 0, skipped: 0, failed: 0 };
    const rows = await RunModel.aggregate<{ _id: string; n: number }>([{ $match: { workspaceId: ws, createdAt: { $gte: from, $lt: to } } }, { $group: { _id: "$result", n: { $sum: 1 } } }]);
    const get = (s: string) => rows.find((r) => r._id === s)?.n ?? 0;
    return { fired: get("FIRED"), skipped: get("SKIPPED"), failed: get("FAILED") };
  }

  async getSnapshot(workspaceId: string, accountId: string, key: string) {
    const ws = toObjectId(workspaceId);
    const acc = toObjectId(accountId);
    if (!ws || !acc) return null;
    const d = await AnalyticsSnapshotModel.findOne({ workspaceId: ws, accountId: acc, key }).lean<SnapshotDoc>();
    return d ? { metrics: d.metrics, fetchedAt: d.fetchedAt } : null;
  }

  async saveSnapshot(workspaceId: string, accountId: string, key: string, metrics: Record<string, number>, at: Date) {
    await AnalyticsSnapshotModel.updateOne({ workspaceId: mustObjectId(workspaceId), accountId: mustObjectId(accountId), key }, { $set: { metrics, fetchedAt: at } }, { upsert: true });
  }

  async deleteForWorkspace(workspaceId: string) {
    const ws = toObjectId(workspaceId);
    if (ws) await AnalyticsSnapshotModel.deleteMany({ workspaceId: ws });
  }
}
