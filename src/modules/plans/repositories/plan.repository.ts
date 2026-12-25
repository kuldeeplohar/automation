import type { TxOptions } from "@/shared/db/unit-of-work";
import type { Plan, PlanInput } from "../domain/plan";

/** Plans are global configuration (not tenant data); writes are admin-only. */
export interface PlanRepository {
  findById(planId: string, opts?: TxOptions): Promise<Plan | null>;
  findDefault(opts?: TxOptions): Promise<Plan | null>;
  list(): Promise<Plan[]>;
  upsertBySlug(input: PlanInput): Promise<Plan>;
}
