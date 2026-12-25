import { mustObjectId, toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import type { NewSession, Session } from "../domain/session";
import { SessionModel, type SessionDoc } from "./session.model";
import type { SessionRepository } from "./session.repository";

function toSession(doc: SessionDoc): Session {
  return {
    id: doc._id.toHexString(),
    userId: doc.userId.toHexString(),
    userAgent: doc.userAgent,
    ip: doc.ip,
    createdAt: doc.createdAt,
    lastSeenAt: doc.lastSeenAt,
    expiresAt: doc.expiresAt,
  };
}

export class MongoSessionRepository implements SessionRepository {
  async create(input: NewSession, opts?: TxOptions): Promise<Session> {
    const [doc] = await SessionModel.create(
      [{ userId: mustObjectId(input.userId), tokenHash: input.tokenHash, userAgent: input.userAgent, ip: input.ip, lastSeenAt: new Date(), expiresAt: input.expiresAt }],
      sessionOpts(opts),
    );
    return toSession(doc!.toObject());
  }

  async findActiveByTokenHash(tokenHash: string, now: Date): Promise<Session | null> {
    const doc = await SessionModel.findOne({ tokenHash, expiresAt: { $gt: now } }).lean<SessionDoc>();
    return doc ? toSession(doc) : null;
  }

  async touch(sessionId: string, userId: string, at: Date): Promise<void> {
    const id = toObjectId(sessionId);
    const user = toObjectId(userId);
    if (!id || !user) return;
    await SessionModel.updateOne({ _id: id, userId: user }, { $set: { lastSeenAt: at } });
  }

  async listForUser(userId: string, now: Date): Promise<Session[]> {
    const user = toObjectId(userId);
    if (!user) return [];
    const docs = await SessionModel.find({ userId: user, expiresAt: { $gt: now } }).sort({ lastSeenAt: -1 }).limit(100).lean<SessionDoc[]>();
    return docs.map(toSession);
  }

  async deleteForUser(sessionId: string, userId: string, opts?: TxOptions): Promise<boolean> {
    const id = toObjectId(sessionId);
    const user = toObjectId(userId);
    if (!id || !user) return false;
    const res = await SessionModel.deleteOne({ _id: id, userId: user }, sessionOpts(opts));
    return res.deletedCount === 1;
  }

  async deleteByTokenHash(tokenHash: string): Promise<void> {
    await SessionModel.deleteOne({ tokenHash });
  }

  async deleteAllForUser(userId: string, exceptSessionId?: string, opts?: TxOptions): Promise<number> {
    const user = toObjectId(userId);
    if (!user) return 0;
    const filter: Record<string, unknown> = { userId: user };
    const except = toObjectId(exceptSessionId);
    if (except) filter._id = { $ne: except };
    const res = await SessionModel.deleteMany(filter, sessionOpts(opts));
    return res.deletedCount;
  }
}
