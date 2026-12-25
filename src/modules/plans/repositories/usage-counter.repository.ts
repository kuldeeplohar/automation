import type { TxOptions } from "@/shared/db/unit-of-work";
import type { UsageCounter, UsageMetric } from "../domain/plan";

export interface UsageCounterRepository {
  /**
   * Atomically add `amount` if the result stays within `limit` (null = no limit).
   * Returns the new value, or `null` when the limit would be exceeded.
   */
  reserve(workspaceId: string, metric: UsageMetric, period: string, amount: number, limit: number | null, opts?: TxOptions): Promise<number | null>;
  /** Give back a reservation (e.g. the AI call failed). Never goes below zero. */
  release(workspaceId: string, metric: UsageMetric, period: string, amount: number, opts?: TxOptions): Promise<void>;
  listForWorkspace(workspaceId: string, period?: string): Promise<UsageCounter[]>;
  deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void>;
}
