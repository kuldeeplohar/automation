import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { syncIndexes } from "@/server/migrations";
import { DEFAULT_PLANS } from "@/modules/plans/domain/plan";
import { MongoPlanRepository } from "@/modules/plans/repositories/plan.mongo.repository";

/** Each test file gets its own database on the shared replica set. */
export async function connectTestDb(): Promise<void> {
  const base = process.env.MONGODB_URI!;
  const url = new URL(base);
  url.pathname = `/test_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  await mongoose.connect(url.toString());
  await syncIndexes();
}

export async function seedPlans(): Promise<void> {
  const repo = new MongoPlanRepository();
  for (const plan of DEFAULT_PLANS) await repo.upsertBySlug(plan);
}

export async function clearDb(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) return;
  const collections = await db.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
}

export async function disconnectTestDb(): Promise<void> {
  await mongoose.connection.db?.dropDatabase();
  await mongoose.disconnect();
}
