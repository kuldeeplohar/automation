import { mustObjectId, toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import type { PostFormat } from "@/modules/media/domain/media-rules";
import type { AutopilotConfig } from "../domain/autopilot";
import type { AiLanguage } from "../domain/generation";
import { AutopilotModel, type AutopilotDoc } from "./autopilot.model";
import type { AutopilotPatch, AutopilotRepository, AutopilotSchedulerRepository } from "./autopilot.repository";

const toConfig = (d: AutopilotDoc): AutopilotConfig => ({
  workspaceId: d.workspaceId.toHexString(),
  enabled: d.enabled,
  paused: d.paused,
  topics: d.topics ?? [],
  days: d.days ?? [],
  times: d.times ?? [],
  targets: (d.targets ?? []).map((t) => ({ socialAccountId: t.socialAccountId.toHexString(), format: t.format as PostFormat })),
  mode: d.mode,
  dailyCap: d.dailyCap,
  language: (d.language as AiLanguage | null) ?? null,
  topicCursor: d.topicCursor ?? 0,
  nextSlotAt: d.nextSlotAt ?? null,
  lastRunAt: d.lastRunAt ?? null,
  lastError: d.lastError ?? null,
  updatedAt: d.updatedAt ?? null,
});

function toSet(patch: AutopilotPatch): Record<string, unknown> {
  const set: Record<string, unknown> = { ...patch };
  if (patch.targets) set.targets = patch.targets.map((t) => ({ socialAccountId: mustObjectId(t.socialAccountId), format: t.format }));
  return set;
}

export class MongoAutopilotRepository implements AutopilotRepository, AutopilotSchedulerRepository {
  async get(workspaceId: string): Promise<AutopilotConfig | null> {
    const ws = toObjectId(workspaceId);
    if (!ws) return null;
    const d = await AutopilotModel.findOne({ workspaceId: ws }).lean<AutopilotDoc>();
    return d ? toConfig(d) : null;
  }

  async upsert(workspaceId: string, patch: AutopilotPatch): Promise<AutopilotConfig> {
    const d = await AutopilotModel.findOneAndUpdate({ workspaceId: mustObjectId(workspaceId) }, { $set: toSet(patch) }, { upsert: true, returnDocument: "after" }).lean<AutopilotDoc>();
    return toConfig(d!);
  }

  async deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void> {
    const ws = toObjectId(workspaceId);
    if (!ws) return;
    await AutopilotModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
  }

  async claimDue(before: Date, leaseUntil: Date): Promise<AutopilotConfig | null> {
    const d = await AutopilotModel.findOneAndUpdate(
      { enabled: true, paused: false, nextSlotAt: { $ne: null, $lte: before }, $or: [{ lockedUntil: null }, { lockedUntil: { $lt: new Date() } }] },
      { $set: { lockedUntil: leaseUntil } },
      { sort: { nextSlotAt: 1 }, returnDocument: "after" },
    ).lean<AutopilotDoc>();
    return d ? toConfig(d) : null;
  }

  async release(workspaceId: string, patch: AutopilotPatch): Promise<void> {
    await AutopilotModel.updateOne({ workspaceId: mustObjectId(workspaceId) }, { $set: { ...toSet(patch), lockedUntil: null } });
  }
}
