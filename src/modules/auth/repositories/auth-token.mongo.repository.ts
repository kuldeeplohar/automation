import { mustObjectId, toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import type { AuthTokenPurpose } from "../domain/session";
import { AuthTokenModel, type AuthTokenDoc } from "./auth-token.model";
import type { AuthTokenRepository } from "./auth-token.repository";

export class MongoAuthTokenRepository implements AuthTokenRepository {
  async create(input: { userId: string; purpose: AuthTokenPurpose; tokenHash: string; expiresAt: Date }, opts?: TxOptions): Promise<void> {
    await AuthTokenModel.create(
      [{ userId: mustObjectId(input.userId), purpose: input.purpose, tokenHash: input.tokenHash, expiresAt: input.expiresAt }],
      sessionOpts(opts),
    );
  }

  async consume(tokenHash: string, purpose: AuthTokenPurpose, now: Date, opts?: TxOptions): Promise<string | null> {
    const doc = await AuthTokenModel.findOneAndUpdate(
      { tokenHash, purpose, usedAt: null, expiresAt: { $gt: now } },
      { $set: { usedAt: now } },
      { ...sessionOpts(opts), returnDocument: "after" },
    ).lean<AuthTokenDoc>();
    return doc ? doc.userId.toHexString() : null;
  }

  async invalidateForUser(userId: string, purpose: AuthTokenPurpose, now: Date, opts?: TxOptions): Promise<void> {
    const user = toObjectId(userId);
    if (!user) return;
    await AuthTokenModel.updateMany({ userId: user, purpose, usedAt: null }, { $set: { usedAt: now } }, sessionOpts(opts));
  }

  async deleteAllForUser(userId: string, opts?: TxOptions): Promise<void> {
    const user = toObjectId(userId);
    if (!user) return;
    await AuthTokenModel.deleteMany({ userId: user }, sessionOpts(opts));
  }
}
