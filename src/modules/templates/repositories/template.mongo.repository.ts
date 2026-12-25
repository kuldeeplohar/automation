import { mustObjectId, toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import type { Template } from "../domain/template";
import { TemplateModel, type TemplateDoc } from "./template.model";
import type { TemplateInput, TemplateRepository } from "./template.repository";

const toTemplate = (d: TemplateDoc): Template => ({
  id: d._id.toHexString(),
  workspaceId: d.workspaceId.toHexString(),
  name: d.name,
  body: d.body,
  variables: d.variables ?? [],
  defaults: d.defaults ?? {},
  createdAt: d.createdAt,
  updatedAt: d.updatedAt,
});

function scope(workspaceId: string, id: string) {
  const ws = toObjectId(workspaceId);
  const oid = toObjectId(id);
  return ws && oid ? { _id: oid, workspaceId: ws } : null;
}

export class MongoTemplateRepository implements TemplateRepository {
  async create(workspaceId: string, input: TemplateInput): Promise<Template> {
    return toTemplate((await TemplateModel.create({ ...input, workspaceId: mustObjectId(workspaceId) })).toObject());
  }

  async update(workspaceId: string, templateId: string, input: TemplateInput): Promise<Template | null> {
    const filter = scope(workspaceId, templateId);
    if (!filter) return null;
    const d = await TemplateModel.findOneAndUpdate(filter, { $set: input }, { returnDocument: "after" }).lean<TemplateDoc>();
    return d ? toTemplate(d) : null;
  }

  async findById(workspaceId: string, templateId: string): Promise<Template | null> {
    const filter = scope(workspaceId, templateId);
    if (!filter) return null;
    const d = await TemplateModel.findOne(filter).lean<TemplateDoc>();
    return d ? toTemplate(d) : null;
  }

  async list(workspaceId: string): Promise<Template[]> {
    const ws = toObjectId(workspaceId);
    if (!ws) return [];
    return (await TemplateModel.find({ workspaceId: ws }).sort({ updatedAt: -1 }).limit(200).lean<TemplateDoc[]>()).map(toTemplate);
  }

  async delete(workspaceId: string, templateId: string): Promise<boolean> {
    const filter = scope(workspaceId, templateId);
    if (!filter) return false;
    return (await TemplateModel.deleteOne(filter)).deletedCount === 1;
  }

  async deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void> {
    const ws = toObjectId(workspaceId);
    if (!ws) return;
    await TemplateModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
  }
}
