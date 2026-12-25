import type { MetaUsage } from "./usage";

/**
 * Remembers Meta's usage headers per app and per object (Page / IG user) and
 * says when to slow down, before Meta starts refusing calls.
 */
export class MetaUsageTracker {
  private readonly state = new Map<string, { percent: number; until: number; at: number }>();

  constructor(private readonly thresholdPercent = 85, private readonly now: () => number = Date.now) {}

  record(appId: string, usage: MetaUsage): void {
    const t = this.now();
    const until = usage.regainAccessMinutes > 0 ? t + usage.regainAccessMinutes * 60_000 : 0;
    if (usage.app) this.set(`app:${appId}`, Math.max(usage.app.callCount, usage.app.totalCpuTime, usage.app.totalTime), until, t);
    for (const [objectId, entries] of Object.entries(usage.businessUseCase)) {
      const pct = Math.max(0, ...entries.flatMap((e) => [e.callCount, e.totalCpuTime, e.totalTime]));
      const regain = Math.max(0, ...entries.map((e) => e.estimatedTimeToRegainAccess));
      this.set(`obj:${objectId}`, pct, regain > 0 ? t + regain * 60_000 : 0, t);
    }
  }

  private set(key: string, percent: number, until: number, at: number) {
    this.state.set(key, { percent, until, at });
  }

  /** When work for this app/objects may continue, or null if it can go now. */
  resumeAt(appId: string, objectIds: string[]): Date | null {
    const t = this.now();
    let latest = 0;
    for (const key of [`app:${appId}`, ...objectIds.map((o) => `obj:${o}`)]) {
      const s = this.state.get(key);
      if (!s) continue;
      if (s.until > t) latest = Math.max(latest, s.until);
      // Usage percentages decay over an hour; back off while recently high.
      else if (s.percent >= this.thresholdPercent && t - s.at < 10 * 60_000) latest = Math.max(latest, s.at + 10 * 60_000);
    }
    return latest > t ? new Date(latest) : null;
  }
}
