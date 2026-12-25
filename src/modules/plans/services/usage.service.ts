import { NotFoundError, QuotaExceededError } from "@/shared/errors";
import type { Clock } from "@/shared/clock";
import { METRIC_LIMIT_KEY, type UsageMetric } from "../domain/plan";
import type { PlanRepository } from "../repositories/plan.repository";
import type { UsageCounterRepository } from "../repositories/usage-counter.repository";

export interface WorkspaceRef {
  id: string;
  planId: string;
  timezone: string;
}

export interface Reservation {
  workspaceId: string;
  metric: UsageMetric;
  period: string;
  amount: number;
}

const METRIC_LABEL: Record<UsageMetric, string> = {
  posts: "posts this month",
  aiText: "AI text generations this month",
  aiImages: "AI images this month",
};

/** YYYY-MM in the given IANA timezone. */
export function usagePeriod(at: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit" }).formatToParts(at);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  return `${year}-${month}`;
}

export class UsageService {
  constructor(
    private readonly plans: PlanRepository,
    private readonly counters: UsageCounterRepository,
    private readonly clock: Clock,
  ) {}

  /** Reserve usage before an expensive call. Refund with `release` if the call fails. */
  async reserve(workspace: WorkspaceRef, metric: UsageMetric, amount = 1): Promise<Reservation> {
    const plan = await this.plans.findById(workspace.planId);
    if (!plan) throw new NotFoundError("Your plan could not be found. Contact support.");
    const limit = plan.limits[METRIC_LIMIT_KEY[metric]];
    const period = usagePeriod(this.clock.now(), workspace.timezone);
    const result = await this.counters.reserve(workspace.id, metric, period, amount, limit);
    if (result === null) {
      throw new QuotaExceededError(`You have used all ${limit ?? 0} ${METRIC_LABEL[metric]} on the ${plan.name} plan.`);
    }
    return { workspaceId: workspace.id, metric, period, amount };
  }

  async release(reservation: Reservation): Promise<void> {
    await this.counters.release(reservation.workspaceId, reservation.metric, reservation.period, reservation.amount);
  }

  async summary(workspace: WorkspaceRef) {
    const plan = await this.plans.findById(workspace.planId);
    const period = usagePeriod(this.clock.now(), workspace.timezone);
    const counters = await this.counters.listForWorkspace(workspace.id, period);
    const used = (metric: UsageMetric) => counters.find((c) => c.metric === metric)?.used ?? 0;
    return {
      plan,
      period,
      metrics: (Object.keys(METRIC_LIMIT_KEY) as UsageMetric[]).map((metric) => ({
        metric,
        used: used(metric),
        limit: plan ? plan.limits[METRIC_LIMIT_KEY[metric]] : 0,
      })),
    };
  }
}
