import { mustObjectId, toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import { DEFAULT_TIMEZONE, type BrandProfile, type NewWorkspace, type Workspace } from "../domain/workspace";
import { UserModel } from "./user.model";
import { WorkspaceModel, type WorkspaceDoc } from "./workspace.model";
import type { AdminWorkspaceRepository, WorkspaceOwnerIdRepository, WorkspaceOwnerRepository, WorkspaceRepository } from "./workspace.repository";

function toWorkspace(doc: WorkspaceDoc): Workspace {
  return {
    id: doc._id.toHexString(),
    ownerId: doc.ownerId.toHexString(),
    name: doc.name,
    planId: doc.planId.toHexString(),
    timezone: doc.timezone,
    brandProfile: { ...(doc.brandProfile ?? {}) },
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class MongoWorkspaceRepository implements WorkspaceRepository {
  async create(input: NewWorkspace, opts?: TxOptions): Promise<Workspace> {
    const [doc] = await WorkspaceModel.create(
      [
        {
          ownerId: mustObjectId(input.ownerId),
          name: input.name,
          planId: mustObjectId(input.planId),
          timezone: input.timezone ?? DEFAULT_TIMEZONE,
        },
      ],
      sessionOpts(opts),
    );
    return toWorkspace(doc!.toObject());
  }

  async findForOwner(workspaceId: string, ownerId: string, opts?: TxOptions): Promise<Workspace | null> {
    const id = toObjectId(workspaceId);
    const owner = toObjectId(ownerId);
    if (!id || !owner) return null;
    const doc = await WorkspaceModel.findOne({ _id: id, ownerId: owner }, null, sessionOpts(opts)).lean<WorkspaceDoc>();
    return doc ? toWorkspace(doc) : null;
  }

  async listForOwner(ownerId: string, opts?: TxOptions): Promise<Workspace[]> {
    const owner = toObjectId(ownerId);
    if (!owner) return [];
    const docs = await WorkspaceModel.find({ ownerId: owner }, null, sessionOpts(opts)).sort({ createdAt: 1 }).lean<WorkspaceDoc[]>();
    return docs.map(toWorkspace);
  }

  async update(
    workspaceId: string,
    ownerId: string,
    patch: { name?: string; timezone?: string; brandProfile?: BrandProfile },
    opts?: TxOptions,
  ): Promise<Workspace | null> {
    const id = toObjectId(workspaceId);
    const owner = toObjectId(ownerId);
    if (!id || !owner) return null;
    const set: Record<string, unknown> = {};
    if (patch.name !== undefined) set.name = patch.name;
    if (patch.timezone !== undefined) set.timezone = patch.timezone;
    if (patch.brandProfile !== undefined) set.brandProfile = patch.brandProfile;
    const doc = await WorkspaceModel.findOneAndUpdate({ _id: id, ownerId: owner }, { $set: set }, {
      ...sessionOpts(opts),
      returnDocument: "after",
    }).lean<WorkspaceDoc>();
    return doc ? toWorkspace(doc) : null;
  }

  async deleteAllForOwner(ownerId: string, opts?: TxOptions): Promise<string[]> {
    const owner = toObjectId(ownerId);
    if (!owner) return [];
    const docs = await WorkspaceModel.find({ ownerId: owner }, { _id: 1 }, sessionOpts(opts)).lean<Array<{ _id: WorkspaceDoc["_id"] }>>();
    await WorkspaceModel.deleteMany({ ownerId: owner }, sessionOpts(opts));
    return docs.map((d) => d._id.toHexString());
  }
}

export class MongoWorkspaceOwnerRepository implements WorkspaceOwnerRepository {
  async findOwnerEmail(workspaceId: string): Promise<string | null> {
    const id = toObjectId(workspaceId);
    if (!id) return null;
    const ws = await WorkspaceModel.findById(id, { ownerId: 1 }).lean<Pick<WorkspaceDoc, "ownerId">>();
    if (!ws) return null;
    const user = await UserModel.findById(ws.ownerId, { email: 1 }).lean<{ email: string }>();
    return user?.email ?? null;
  }
}

export class MongoWorkspaceOwnerIdRepository implements WorkspaceOwnerIdRepository {
  async findOwnerId(workspaceId: string): Promise<string | null> {
    const id = toObjectId(workspaceId);
    if (!id) return null;
    const ws = await WorkspaceModel.findById(id, { ownerId: 1 }).lean<Pick<WorkspaceDoc, "ownerId">>();
    return ws ? ws.ownerId.toHexString() : null;
  }
}

export class MongoAdminWorkspaceRepository implements AdminWorkspaceRepository {
  async findByOwner(ownerId: string) {
    const owner = toObjectId(ownerId);
    if (!owner) return null;
    const d = await WorkspaceModel.findOne({ ownerId: owner }, { planId: 1, name: 1 }).sort({ createdAt: 1 }).lean<Pick<WorkspaceDoc, "_id" | "planId" | "name">>();
    return d ? { id: d._id.toHexString(), planId: d.planId.toHexString(), name: d.name } : null;
  }

  async setPlan(workspaceId: string, planId: string) {
    const id = toObjectId(workspaceId);
    const plan = toObjectId(planId);
    if (!id || !plan) return false;
    return (await WorkspaceModel.updateOne({ _id: id }, { $set: { planId: plan } })).matchedCount === 1;
  }

  async countByPlan() {
    const rows = await WorkspaceModel.aggregate<{ _id: unknown; n: number }>([{ $group: { _id: "$planId", n: { $sum: 1 } } }]);
    return Object.fromEntries(rows.map((r) => [String(r._id), r.n]));
  }
}
