import { toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import type { Locale, NewUser, User, UserWithPassword } from "../domain/user";
import { UserModel, type UserDoc } from "./user.model";
import type { UserRepository } from "./user.repository";

type UserRow = Omit<UserDoc, "passwordHash"> & { passwordHash?: string };

export function toUser(doc: UserRow): User {
  return {
    id: doc._id.toHexString(),
    email: doc.email,
    name: doc.name,
    role: doc.role,
    status: doc.status,
    locale: doc.locale ?? "en",
    emailVerifiedAt: doc.emailVerifiedAt ?? null,
    passwordChangedAt: doc.passwordChangedAt ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class MongoUserRepository implements UserRepository {
  async create(input: NewUser, opts?: TxOptions): Promise<User> {
    const [doc] = await UserModel.create(
      [
        {
          email: input.email,
          name: input.name,
          passwordHash: input.passwordHash,
          role: input.role,
          emailVerifiedAt: input.emailVerifiedAt ?? null,
        },
      ],
      sessionOpts(opts),
    );
    return toUser(doc!.toObject());
  }

  async findById(userId: string, opts?: TxOptions): Promise<User | null> {
    const id = toObjectId(userId);
    if (!id) return null;
    const doc = await UserModel.findById(id, null, sessionOpts(opts)).lean<UserRow>();
    return doc ? toUser(doc) : null;
  }

  async findByEmail(email: string, opts?: TxOptions): Promise<User | null> {
    const doc = await UserModel.findOne({ email: email.toLowerCase() }, null, sessionOpts(opts)).lean<UserRow>();
    return doc ? toUser(doc) : null;
  }

  async findByEmailWithPassword(email: string): Promise<UserWithPassword | null> {
    const doc = await UserModel.findOne({ email: email.toLowerCase() }).select("+passwordHash").lean<UserDoc>();
    return doc ? { ...toUser(doc), passwordHash: doc.passwordHash } : null;
  }

  async findByIdWithPassword(userId: string): Promise<UserWithPassword | null> {
    const id = toObjectId(userId);
    if (!id) return null;
    const doc = await UserModel.findById(id).select("+passwordHash").lean<UserDoc>();
    return doc ? { ...toUser(doc), passwordHash: doc.passwordHash } : null;
  }

  async markEmailVerified(userId: string, at: Date, opts?: TxOptions): Promise<void> {
    const id = toObjectId(userId);
    if (!id) return;
    await UserModel.updateOne({ _id: id, emailVerifiedAt: null }, { $set: { emailVerifiedAt: at } }, sessionOpts(opts));
  }

  async updatePassword(userId: string, passwordHash: string, at: Date, opts?: TxOptions): Promise<void> {
    const id = toObjectId(userId);
    if (!id) return;
    await UserModel.updateOne({ _id: id }, { $set: { passwordHash, passwordChangedAt: at } }, sessionOpts(opts));
  }

  async updateProfile(userId: string, patch: { name?: string; locale?: Locale }, opts?: TxOptions): Promise<User | null> {
    const id = toObjectId(userId);
    if (!id) return null;
    const set: Record<string, unknown> = {};
    if (patch.name !== undefined) set.name = patch.name;
    if (patch.locale !== undefined) set.locale = patch.locale;
    const doc = await UserModel.findOneAndUpdate({ _id: id }, { $set: set }, { ...sessionOpts(opts), returnDocument: "after" }).lean<UserRow>();
    return doc ? toUser(doc) : null;
  }

  async delete(userId: string, opts?: TxOptions): Promise<void> {
    const id = toObjectId(userId);
    if (!id) return;
    await UserModel.deleteOne({ _id: id }, sessionOpts(opts));
  }

  countActiveAdmins(): Promise<number> {
    return UserModel.countDocuments({ role: "ADMIN", status: "ACTIVE" });
  }
}
