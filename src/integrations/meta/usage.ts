/**
 * Meta usage headers. Each value is a percentage (0-100) of the limit used.
 * The worker slows down per app and per account before reaching 100.
 */
export interface MetaUsage {
  /** X-App-Usage: call_count / total_cputime / total_time */
  app?: { callCount: number; totalCpuTime: number; totalTime: number };
  /** X-Business-Use-Case-Usage keyed by object id (Page / IG user). */
  businessUseCase: Record<string, { type: string; callCount: number; totalCpuTime: number; totalTime: number; estimatedTimeToRegainAccess: number }[]>;
  /** Highest percentage seen in any header. */
  maxPercent: number;
  /** Minutes Meta says until access returns, if throttled. */
  regainAccessMinutes: number;
}

type HeaderBag = { get(name: string): string | null };

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function parseUsageHeaders(headers: HeaderBag): MetaUsage {
  const usage: MetaUsage = { businessUseCase: {}, maxPercent: 0, regainAccessMinutes: 0 };
  const app = headers.get("x-app-usage");
  if (app) {
    try {
      const v = JSON.parse(app) as Record<string, unknown>;
      usage.app = { callCount: num(v.call_count), totalCpuTime: num(v.total_cputime), totalTime: num(v.total_time) };
      usage.maxPercent = Math.max(usage.maxPercent, usage.app.callCount, usage.app.totalCpuTime, usage.app.totalTime);
    } catch {
      /* ignore malformed header */
    }
  }
  const buc = headers.get("x-business-use-case-usage");
  if (buc) {
    try {
      const v = JSON.parse(buc) as Record<string, Array<Record<string, unknown>>>;
      for (const [id, entries] of Object.entries(v)) {
        if (!Array.isArray(entries)) continue;
        usage.businessUseCase[id] = entries.map((e) => ({
          type: String(e.type ?? ""),
          callCount: num(e.call_count),
          totalCpuTime: num(e.total_cputime),
          totalTime: num(e.total_time),
          estimatedTimeToRegainAccess: num(e.estimated_time_to_regain_access),
        }));
        for (const e of usage.businessUseCase[id]!) {
          usage.maxPercent = Math.max(usage.maxPercent, e.callCount, e.totalCpuTime, e.totalTime);
          usage.regainAccessMinutes = Math.max(usage.regainAccessMinutes, e.estimatedTimeToRegainAccess);
        }
      }
    } catch {
      /* ignore malformed header */
    }
  }
  return usage;
}
