import { toObjectId } from "@/shared/db/ids";
import { sessionOpts } from "@/shared/db/mongo-unit-of-work";
import type { TxOptions } from "@/shared/db/unit-of-work";
import type { Plan, PlanInput } from "../domain/plan";
import { PlanModel, type PlanDoc } from "./plan.model";
import type { PlanRepository } from "./plan.repository";

function toPlan(doc: PlanDoc): Plan {
  return {
    id: doc._id.toHexString(),
    slug: doc.slug,
    name: doc.name,
    isDefault: doc.isDefault,
    active: doc.active,
    limits: {
      accounts: doc.limits.accounts ?? null,
      postsPerMonth: doc.limits.postsPerMonth ?? null,
      aiTextPerMonth: doc.limits.aiTextPerMonth ?? null,
      aiImagesPerMonth: doc.limits.aiImagesPerMonth ?? null,
      automations: doc.limits.automations ?? null,
      storageBytes: doc.limits.storageBytes ?? null,
    },
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class MongoPlanRepository implements PlanRepository {
  async findById(planId: string, opts?: TxOptions): Promise<Plan | null> {
    const id = toObjectId(planId);
    if (!id) return null;
    const doc = await PlanModel.findById(id, null, sessionOpts(opts)).lean<PlanDoc>();
    return doc ? toPlan(doc) : null;
  }

  async findDefault(opts?: TxOptions): Promise<Plan | null> {
    const doc = await PlanModel.findOne({ isDefault: true, active: true }, null, sessionOpts(opts)).lean<PlanDoc>();
    return doc ? toPlan(doc) : null;
  }

  async list(): Promise<Plan[]> {
    const docs = await PlanModel.find().sort({ createdAt: 1 }).lean<PlanDoc[]>();
    return docs.map(toPlan);
  }

  async upsertBySlug(input: PlanInput): Promise<Plan> {
    if (input.isDefault) {
      await PlanModel.updateMany({ isDefault: true, slug: { $ne: input.slug } }, { $set: { isDefault: false } });
    }
    const doc = await PlanModel.findOneAndUpdate(
      { slug: input.slug },
      { $set: { name: input.name, isDefault: input.isDefault, active: input.active, limits: input.limits } },
      { upsert: true, returnDocument: "after" },
    ).lean<PlanDoc>();
    return toPlan(doc!);
  }
}
