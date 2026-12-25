import { toObjectId } from "@/shared/db/ids";
import { clampLimit, decodeCursor, toPage, type Page, type PageRequest } from "@/shared/pagination";
import { USER_STATUSES, type Role, type User, type UserStatus } from "../domain/user";
import type { AdminUserRepository } from "./admin-user.repository";
import { UserModel, type UserDoc } from "./user.model";
import { toUser } from "./user.mongo.repository";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export class MongoAdminUserRepository implements AdminUserRepository {
  async list(filter: { search?: string; status?: UserStatus; role?: Role }, page: PageRequest): Promise<Page<User>> {
    const limit = clampLimit(page.limit);
    const query: Record<string, unknown> = {};
    if (filter.status) query.status = filter.status;
    if (filter.role) query.role = filter.role;
    if (filter.search?.trim()) {
      const rx = new RegExp(escapeRegex(filter.search.trim().slice(0, 100)), "i");
      query.$or = [{ email: rx }, { name: rx }];
    }
    const cursor = decodeCursor(page.cursor);
    if (cursor && typeof cursor.v === "string") {
      const at = new Date(cursor.v);
      query.$and = [{ $or: [{ createdAt: { $lt: at } }, { createdAt: at, _id: { $lt: toObjectId(cursor.id) } }] }];
    }
    const rows = await UserModel.find(query).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).lean<UserDoc[]>();
    return toPage(rows.map(toUser), limit, (u) => ({ v: u.createdAt.toISOString(), id: u.id }));
  }

  async countByStatus(): Promise<Record<UserStatus, number>> {
    const rows = await UserModel.aggregate<{ _id: UserStatus; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }]);
    const out = Object.fromEntries(USER_STATUSES.map((s) => [s, 0])) as Record<UserStatus, number>;
    for (const row of rows) out[row._id] = row.n;
    return out;
  }

  countCreatedSince(since: Date): Promise<number> {
    return UserModel.countDocuments({ createdAt: { $gte: since } });
  }

  async setStatus(userId: string, status: UserStatus): Promise<User | null> {
    const id = toObjectId(userId);
    if (!id) return null;
    const doc = await UserModel.findOneAndUpdate({ _id: id }, { $set: { status } }, { returnDocument: "after" }).lean<UserDoc>();
    return doc ? toUser(doc) : null;
  }

  countAdmins(): Promise<number> {
    return UserModel.countDocuments({ role: "ADMIN", status: "ACTIVE" });
  }
}
