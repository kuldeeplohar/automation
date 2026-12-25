import { mustObjectId } from "@/shared/db/ids";
import { DeletionRequestModel, type DeletionRequestDoc } from "./deletion-request.model";
import type { DeletionRequestRepository } from "./deletion-request.repository";

export class MongoDeletionRequestRepository implements DeletionRequestRepository {
  async create(input: { code: string; workspaceId: string; userIdHash: string; deletedContacts: number; completedAt: Date }) {
    await DeletionRequestModel.create({ ...input, workspaceId: mustObjectId(input.workspaceId) });
  }

  async findByCode(code: string) {
    if (!/^[A-Za-z0-9_-]{10,40}$/.test(code)) return null;
    const d = await DeletionRequestModel.findOne({ code }).lean<DeletionRequestDoc>();
    return d ? { code: d.code, completedAt: d.completedAt } : null;
  }
}
