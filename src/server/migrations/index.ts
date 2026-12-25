import mongoose from "mongoose";
import { DEFAULT_PLANS } from "@/modules/plans/domain/plan";
import { MongoPlanRepository } from "@/modules/plans/repositories/plan.mongo.repository";
import { ALL_MODELS } from "../models";

export interface Migration {
  id: string;
  description: string;
  up(): Promise<void>;
}

/** Append-only. Never edit or reorder a migration that has run in production. */
export const MIGRATIONS: Migration[] = [
  {
    id: "0001-seed-default-plans",
    description: "Create the Free and Pro plans",
    async up() {
      const plans = new MongoPlanRepository();
      const existing = await plans.list();
      for (const plan of DEFAULT_PLANS) {
        if (!existing.some((p) => p.slug === plan.slug)) await plans.upsertBySlug(plan);
      }
    },
  },
];

interface MigrationRecord {
  _id: string;
  description: string;
  appliedAt: Date;
}

export async function syncIndexes(log: (msg: string) => void = () => {}): Promise<void> {
  for (const model of ALL_MODELS) {
    await model.createCollection().catch(() => undefined);
    const dropped = await model.syncIndexes();
    log(`indexes ok: ${model.collection.collectionName}${dropped.length ? ` (dropped ${dropped.join(", ")})` : ""}`);
  }
}

export async function runMigrations(log: (msg: string) => void = () => {}): Promise<string[]> {
  const db = mongoose.connection.db;
  if (!db) throw new Error("Database is not connected");
  await syncIndexes(log);
  const collection = db.collection<MigrationRecord>("migrations");
  const applied = new Set((await collection.find({}, { projection: { _id: 1 } }).toArray()).map((r) => r._id));
  const ran: string[] = [];
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) continue;
    log(`running ${migration.id}: ${migration.description}`);
    await migration.up();
    await collection.insertOne({ _id: migration.id, description: migration.description, appliedAt: new Date() });
    ran.push(migration.id);
  }
  return ran;
}
