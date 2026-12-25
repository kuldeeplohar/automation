import { mustObjectId, toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import type { CapabilityMap } from "../domain/capability";
import type { SocialAccount, SocialAccountStatus } from "../domain/connection";
import type { Platform } from "../domain/features";
import { SocialAccountModel, type SocialAccountDoc } from "./social-account.model";
import type { NewSocialAccount, SocialAccountClaimRepository, SocialAccountRepository } from "./social-account.repository";

function reviveCapabilities(raw: CapabilityMap | undefined): CapabilityMap {
  const out: CapabilityMap = {};
  for (const [feature, rec] of Object.entries(raw ?? {})) {
    if (!rec) continue;
    out[feature as keyof CapabilityMap] = {
      ...rec,
      checkedAt: new Date(rec.checkedAt),
      advancedAccessDeclaredAt: rec.advancedAccessDeclaredAt ? new Date(rec.advancedAccessDeclaredAt) : null,
      verifiedAt: rec.verifiedAt ? new Date(rec.verifiedAt) : null,
      liveTestStartedAt: rec.liveTestStartedAt ? new Date(rec.liveTestStartedAt) : null,
    };
  }
  return out;
}

function toAccount(doc: SocialAccountDoc): SocialAccount {
  return {
    id: doc._id.toHexString(),
    workspaceId: doc.workspaceId.toHexString(),
    connectionId: doc.connectionId.toHexString(),
    platform: doc.platform,
    externalId: doc.externalId,
    name: doc.name,
    username: doc.username ?? null,
    avatarUrl: doc.avatarUrl ?? null,
    linkedPageId: doc.linkedPageId ?? null,
    pageTasks: doc.pageTasks ?? [],
    capabilities: reviveCapabilities(doc.capabilities),
    status: doc.status,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

const NO_TOKEN = { pageTokenEnc: 0 } as const;

export class MongoSocialAccountRepository implements SocialAccountRepository {
  async upsertMany(workspaceId: string, connectionId: string, accounts: NewSocialAccount[], opts?: TxOptions): Promise<SocialAccount[]> {
    const ws = mustObjectId(workspaceId);
    const conn = mustObjectId(connectionId);
    for (const a of accounts) {
      await SocialAccountModel.updateOne(
        { workspaceId: ws, platform: a.platform, externalId: a.externalId },
        {
          $set: {
            connectionId: conn,
            name: a.name,
            username: a.username,
            avatarUrl: a.avatarUrl,
            linkedPageId: a.linkedPageId,
            pageTokenEnc: a.pageTokenEnc,
            pageTasks: a.pageTasks,
            capabilities: a.capabilities,
            status: "ACTIVE",
            claimed: true,
          },
        },
        { ...sessionOpts(opts), upsert: true },
      );
    }
    const docs = await SocialAccountModel.find({ workspaceId: ws, connectionId: conn, claimed: true }, NO_TOKEN, sessionOpts(opts)).lean<SocialAccountDoc[]>();
    return docs.map(toAccount);
  }

  async listForWorkspace(workspaceId: string, opts?: { includeRemoved?: boolean }): Promise<SocialAccount[]> {
    const ws = toObjectId(workspaceId);
    if (!ws) return [];
    const filter: Record<string, unknown> = { workspaceId: ws };
    if (!opts?.includeRemoved) filter.status = { $ne: "REMOVED" };
    const docs = await SocialAccountModel.find(filter, NO_TOKEN).sort({ platform: 1, name: 1 }).lean<SocialAccountDoc[]>();
    return docs.map(toAccount);
  }

  async listForConnection(workspaceId: string, connectionId: string): Promise<SocialAccount[]> {
    const ws = toObjectId(workspaceId);
    const conn = toObjectId(connectionId);
    if (!ws || !conn) return [];
    const docs = await SocialAccountModel.find({ workspaceId: ws, connectionId: conn, claimed: true }, NO_TOKEN).lean<SocialAccountDoc[]>();
    return docs.map(toAccount);
  }

  async findById(workspaceId: string, accountId: string): Promise<SocialAccount | null> {
    const ws = toObjectId(workspaceId);
    const id = toObjectId(accountId);
    if (!ws || !id) return null;
    const doc = await SocialAccountModel.findOne({ _id: id, workspaceId: ws }, NO_TOKEN).lean<SocialAccountDoc>();
    return doc ? toAccount(doc) : null;
  }

  async getPageTokenEnc(workspaceId: string, accountId: string): Promise<string | null> {
    const ws = toObjectId(workspaceId);
    const id = toObjectId(accountId);
    if (!ws || !id) return null;
    const doc = await SocialAccountModel.findOne({ _id: id, workspaceId: ws, claimed: true }, { pageTokenEnc: 1 }).lean<SocialAccountDoc>();
    return doc?.pageTokenEnc ?? null;
  }

  async updateCapabilities(workspaceId: string, accountId: string, capabilities: CapabilityMap, opts?: TxOptions): Promise<void> {
    const ws = toObjectId(workspaceId);
    const id = toObjectId(accountId);
    if (!ws || !id) return;
    await SocialAccountModel.updateOne({ _id: id, workspaceId: ws }, { $set: { capabilities } }, sessionOpts(opts));
  }

  async updatePageToken(workspaceId: string, accountId: string, pageTokenEnc: string, pageTasks: string[]): Promise<void> {
    const ws = toObjectId(workspaceId);
    const id = toObjectId(accountId);
    if (!ws || !id) return;
    await SocialAccountModel.updateOne({ _id: id, workspaceId: ws }, { $set: { pageTokenEnc, pageTasks } });
  }

  async setStatusForConnection(workspaceId: string, connectionId: string, status: SocialAccountStatus, opts?: TxOptions): Promise<void> {
    const ws = toObjectId(workspaceId);
    const conn = toObjectId(connectionId);
    if (!ws || !conn) return;
    await SocialAccountModel.updateMany({ workspaceId: ws, connectionId: conn, claimed: true }, { $set: { status } }, sessionOpts(opts));
  }

  async releaseExcept(workspaceId: string, connectionId: string, keep: Array<{ platform: Platform; externalId: string }>, opts?: TxOptions): Promise<void> {
    const ws = toObjectId(workspaceId);
    const conn = toObjectId(connectionId);
    if (!ws || !conn) return;
    const filter: Record<string, unknown> = { workspaceId: ws, connectionId: conn, claimed: true };
    if (keep.length) filter.$nor = keep.map((k) => ({ platform: k.platform, externalId: k.externalId }));
    await SocialAccountModel.updateMany(filter, { $set: { claimed: false, status: "REMOVED", pageTokenEnc: null } }, sessionOpts(opts));
  }

  async releaseAllForConnection(workspaceId: string, connectionId: string, opts?: TxOptions): Promise<void> {
    await this.releaseExcept(workspaceId, connectionId, [], opts);
  }

  countActive(workspaceId: string): Promise<number> {
    const ws = toObjectId(workspaceId);
    if (!ws) return Promise.resolve(0);
    return SocialAccountModel.countDocuments({ workspaceId: ws, claimed: true });
  }

  async deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void> {
    const ws = toObjectId(workspaceId);
    if (!ws) return;
    await SocialAccountModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
  }
}

export class MongoSocialAccountClaimRepository implements SocialAccountClaimRepository {
  async findClaims(platform: Platform, externalIds: string[]): Promise<Array<{ externalId: string; workspaceId: string }>> {
    if (!externalIds.length) return [];
    const docs = await SocialAccountModel.find({ platform, externalId: { $in: externalIds.map(String) }, claimed: true }, { externalId: 1, workspaceId: 1 }).lean<
      Array<Pick<SocialAccountDoc, "externalId" | "workspaceId">>
    >();
    return docs.map((d) => ({ externalId: d.externalId, workspaceId: d.workspaceId.toHexString() }));
  }
}
