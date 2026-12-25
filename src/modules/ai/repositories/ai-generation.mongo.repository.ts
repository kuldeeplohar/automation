import { mustObjectId, toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import type { AiGeneration } from "../domain/generation";
import { AiGenerationModel, type AiGenerationDoc } from "./ai-generation.model";
import type { AdminAiUsageRepository, AiGenerationRepository, NewAiGeneration } from "./ai-generation.repository";

const toGen = (d: AiGenerationDoc): AiGeneration => ({
  id: d._id.toHexString(),
  workspaceId: d.workspaceId.toHexString(),
  type: d.type,
  status: d.status,
  model: d.model,
  input: d.input ?? {},
  output: d.output ?? null,
  tokens: { input: d.tokens?.input ?? 0, output: d.tokens?.output ?? 0 },
  error: d.error ?? null,
  createdBy: d.createdBy ? d.createdBy.toHexString() : null,
  createdAt: d.createdAt,
});

export class MongoAiGenerationRepository implements AiGenerationRepository {
  async record(input: NewAiGeneration): Promise<AiGeneration> {
    const doc = await AiGenerationModel.create({ ...input, workspaceId: mustObjectId(input.workspaceId), createdBy: toObjectId(input.createdBy) });
    return toGen(doc.toObject());
  }

  async findById(workspaceId: string, id: string): Promise<AiGeneration | null> {
    const ws = toObjectId(workspaceId);
    const oid = toObjectId(id);
    if (!ws || !oid) return null;
    const d = await AiGenerationModel.findOne({ _id: oid, workspaceId: ws }).lean<AiGenerationDoc>();
    return d ? toGen(d) : null;
  }

  async listRecent(workspaceId: string, limit: number): Promise<AiGeneration[]> {
    const ws = toObjectId(workspaceId);
    if (!ws) return [];
    return (await AiGenerationModel.find({ workspaceId: ws }).sort({ createdAt: -1 }).limit(limit).lean<AiGenerationDoc[]>()).map(toGen);
  }

  async deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void> {
    const ws = toObjectId(workspaceId);
    if (!ws) return;
    await AiGenerationModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
  }
}

export class MongoAdminAiUsageRepository implements AdminAiUsageRepository {
  async totals(since: Date) {
    const rows = await AiGenerationModel.aggregate<{ _id: { model: string; type: string }; count: number; i: number; o: number }>([
      { $match: { createdAt: { $gte: since }, status: "SUCCEEDED" } },
      { $group: { _id: { model: "$model", type: "$type" }, count: { $sum: 1 }, i: { $sum: "$tokens.input" }, o: { $sum: "$tokens.output" } } },
      { $sort: { count: -1 } },
    ]);
    return rows.map((r) => ({ model: r._id.model, type: r._id.type, count: r.count, inputTokens: r.i, outputTokens: r.o }));
  }
}
