import { mustObjectId, toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import { emptyWizard, type ConnectionStatus, type MetaConnection, type WizardState } from "../domain/connection";
import { MetaConnectionModel, type MetaConnectionDoc } from "./meta-connection.model";
import { SocialAccountModel } from "./social-account.model";
import type {
  ConnectionHealthRepository,
  EncryptedConnectionSecrets,
  HealthCheckTarget,
  MetaConnectionRepository,
  WebhookConnectionLookup,
  WebhookConnectionRef,
  AdminConnectionRepository,
  AdminConnectionView,
} from "./meta-connection.repository";

/** Never selects the encrypted fields for the public view. */
const PUBLIC_PROJECTION = { appSecretEnc: 0, tokenEnc: 0, verifyTokenEnc: 0 } as const;

function toConnection(doc: Omit<MetaConnectionDoc, "appSecretEnc" | "tokenEnc" | "verifyTokenEnc">): MetaConnection {
  const wizard = { ...emptyWizard(), ...(doc.wizard ?? {}) };
  if (!doc.wizard?.reached) wizard.reached = wizard.step;
  return {
    id: doc._id.toHexString(),
    workspaceId: doc.workspaceId.toHexString(),
    connector: doc.connector,
    graphVersion: doc.graphVersion,
    appId: doc.appId ?? null,
    appSecretMask: doc.appSecretMask ?? null,
    tokenMask: doc.tokenMask ?? null,
    webhookKey: doc.webhookKey,
    scopes: doc.scopes ?? [],
    tokenExpiresAt: doc.tokenExpiresAt ?? null,
    systemUserId: doc.systemUserId ?? null,
    status: doc.status,
    statusReason: doc.statusReason ?? null,
    lastCheckedAt: doc.lastCheckedAt ?? null,
    wizard: {
      ...wizard,
      validation: wizard.validation ? { ...wizard.validation, ranAt: new Date(wizard.validation.ranAt) } : null,
      webhookSubscribedAt: wizard.webhookSubscribedAt ? new Date(wizard.webhookSubscribedAt) : null,
    },
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function scope(workspaceId: string, connectionId: string) {
  const ws = toObjectId(workspaceId);
  const id = toObjectId(connectionId);
  return ws && id ? { _id: id, workspaceId: ws } : null;
}

export class MongoMetaConnectionRepository implements MetaConnectionRepository {
  async createDraft(
    input: { workspaceId: string; webhookKey: string; verifyTokenEnc: string; graphVersion: string; wizard: WizardState },
    opts?: TxOptions,
  ): Promise<MetaConnection> {
    const [doc] = await MetaConnectionModel.create(
      [
        {
          workspaceId: mustObjectId(input.workspaceId),
          webhookKey: input.webhookKey,
          verifyTokenEnc: input.verifyTokenEnc,
          graphVersion: input.graphVersion,
          wizard: input.wizard,
          status: "DRAFT",
          current: true,
        },
      ],
      sessionOpts(opts),
    );
    return toConnection(doc!.toObject());
  }

  async setVerifyToken(workspaceId: string, connectionId: string, verifyTokenEnc: string, opts?: TxOptions): Promise<void> {
    const filter = scope(workspaceId, connectionId);
    if (!filter) return;
    await MetaConnectionModel.updateOne(filter, { $set: { verifyTokenEnc } }, sessionOpts(opts));
  }

  async findCurrent(workspaceId: string): Promise<MetaConnection | null> {
    const ws = toObjectId(workspaceId);
    if (!ws) return null;
    const doc = await MetaConnectionModel.findOne({ workspaceId: ws, current: true }, PUBLIC_PROJECTION).lean<MetaConnectionDoc>();
    return doc ? toConnection(doc) : null;
  }

  async findById(workspaceId: string, connectionId: string): Promise<MetaConnection | null> {
    const filter = scope(workspaceId, connectionId);
    if (!filter) return null;
    const doc = await MetaConnectionModel.findOne(filter, PUBLIC_PROJECTION).lean<MetaConnectionDoc>();
    return doc ? toConnection(doc) : null;
  }

  async updateWizard(workspaceId: string, connectionId: string, wizard: WizardState, opts?: TxOptions): Promise<MetaConnection | null> {
    const filter = scope(workspaceId, connectionId);
    if (!filter) return null;
    const doc = await MetaConnectionModel.findOneAndUpdate(filter, { $set: { wizard } }, {
      ...sessionOpts(opts),
      returnDocument: "after",
      projection: PUBLIC_PROJECTION,
    }).lean<MetaConnectionDoc>();
    return doc ? toConnection(doc) : null;
  }

  async saveCredentials(
    workspaceId: string,
    connectionId: string,
    input: { appId: string; appSecretEnc: string; appSecretMask: string; tokenEnc: string; tokenMask: string },
  ): Promise<void> {
    const filter = scope(workspaceId, connectionId);
    if (!filter) return;
    await MetaConnectionModel.updateOne(filter, { $set: { ...input, scopes: [], tokenExpiresAt: null, systemUserId: null } });
  }

  async saveToken(workspaceId: string, connectionId: string, input: { tokenEnc: string; tokenMask: string }): Promise<void> {
    const filter = scope(workspaceId, connectionId);
    if (!filter) return;
    await MetaConnectionModel.updateOne(filter, { $set: input });
  }

  async updateTokenInfo(
    workspaceId: string,
    connectionId: string,
    input: { scopes: string[]; tokenExpiresAt: Date | null; systemUserId: string | null },
    opts?: TxOptions,
  ): Promise<void> {
    const filter = scope(workspaceId, connectionId);
    if (!filter) return;
    await MetaConnectionModel.updateOne(filter, { $set: input }, sessionOpts(opts));
  }

  async setStatus(workspaceId: string, connectionId: string, status: ConnectionStatus, reason: string | null, checkedAt?: Date, opts?: TxOptions): Promise<void> {
    const filter = scope(workspaceId, connectionId);
    if (!filter) return;
    await MetaConnectionModel.updateOne(
      filter,
      { $set: { status, statusReason: reason, ...(checkedAt ? { lastCheckedAt: checkedAt } : {}) } },
      sessionOpts(opts),
    );
  }

  async getSecrets(workspaceId: string, connectionId: string): Promise<EncryptedConnectionSecrets | null> {
    const filter = scope(workspaceId, connectionId);
    if (!filter) return null;
    const doc = await MetaConnectionModel.findOne(filter, { appId: 1, appSecretEnc: 1, tokenEnc: 1, verifyTokenEnc: 1 }).lean<MetaConnectionDoc>();
    return doc ? { appId: doc.appId, appSecretEnc: doc.appSecretEnc, tokenEnc: doc.tokenEnc, verifyTokenEnc: doc.verifyTokenEnc } : null;
  }

  async disconnect(workspaceId: string, connectionId: string, opts?: TxOptions): Promise<void> {
    const filter = scope(workspaceId, connectionId);
    if (!filter) return;
    await MetaConnectionModel.updateOne(
      filter,
      {
        $set: { status: "DISCONNECTED", statusReason: "Disconnected by the user.", current: false, appSecretEnc: null, tokenEnc: null, verifyTokenEnc: "erased" },
      },
      sessionOpts(opts),
    );
  }

  async deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void> {
    const ws = toObjectId(workspaceId);
    if (!ws) return;
    await MetaConnectionModel.deleteMany({ workspaceId: ws }, sessionOpts(opts));
  }
}

export class MongoWebhookConnectionLookup implements WebhookConnectionLookup {
  async findByWebhookKey(webhookKey: string): Promise<WebhookConnectionRef | null> {
    if (typeof webhookKey !== "string" || !/^[A-Za-z0-9_-]{20,100}$/.test(webhookKey)) return null;
    const doc = await MetaConnectionModel.findOne(
      { webhookKey, current: true },
      { workspaceId: 1, appSecretEnc: 1, verifyTokenEnc: 1, status: 1 },
    ).lean<MetaConnectionDoc>();
    if (!doc) return null;
    return {
      connectionId: doc._id.toHexString(),
      workspaceId: doc.workspaceId.toHexString(),
      appSecretEnc: doc.appSecretEnc,
      verifyTokenEnc: doc.verifyTokenEnc,
      status: doc.status,
    };
  }
}

export class MongoConnectionHealthRepository implements ConnectionHealthRepository {
  async listDue(checkedBefore: Date, limit: number): Promise<HealthCheckTarget[]> {
    const docs = await MetaConnectionModel.find(
      { current: true, status: "ACTIVE", $or: [{ lastCheckedAt: null }, { lastCheckedAt: { $lt: checkedBefore } }] },
      { workspaceId: 1 },
    )
      .sort({ lastCheckedAt: 1 })
      .limit(limit)
      .lean<Array<Pick<MetaConnectionDoc, "_id" | "workspaceId">>>();
    return docs.map((d) => ({ connectionId: d._id.toHexString(), workspaceId: d.workspaceId.toHexString() }));
  }
}

export class MongoAdminConnectionRepository implements AdminConnectionRepository {
  async list(filter: { status?: string }, limit: number): Promise<AdminConnectionView[]> {
    const q: Record<string, unknown> = { current: true };
    if (filter.status) q.status = filter.status;
    const docs = await MetaConnectionModel.find(q, { workspaceId: 1, appId: 1, status: 1, statusReason: 1, lastCheckedAt: 1, tokenExpiresAt: 1, scopes: 1, updatedAt: 1 })
      .sort({ updatedAt: -1 })
      .limit(Math.min(limit, 500))
      .lean<MetaConnectionDoc[]>();
    const counts = await SocialAccountModel.aggregate<{ _id: unknown; n: number }>([{ $match: { connectionId: { $in: docs.map((d) => d._id) }, claimed: true } }, { $group: { _id: "$connectionId", n: { $sum: 1 } } }]);
    return docs.map((d) => ({
      connectionId: d._id.toHexString(),
      workspaceId: d.workspaceId.toHexString(),
      appId: d.appId ?? null,
      status: d.status,
      statusReason: d.statusReason ?? null,
      lastCheckedAt: d.lastCheckedAt ?? null,
      tokenExpiresAt: d.tokenExpiresAt ?? null,
      scopesCount: d.scopes?.length ?? 0,
      accounts: counts.find((c) => String(c._id) === d._id.toHexString())?.n ?? 0,
      updatedAt: d.updatedAt,
    }));
  }

  async countByStatus(): Promise<Record<string, number>> {
    const rows = await MetaConnectionModel.aggregate<{ _id: string; n: number }>([{ $match: { current: true } }, { $group: { _id: "$status", n: { $sum: 1 } } }]);
    return Object.fromEntries(rows.map((r) => [r._id, r.n]));
  }
}
