import { RateLimitModel } from "./rate-limit.model";
import type { RateLimitStore } from "./rate-limiter";

/** Fixed-window counter: one document per key and window; TTL cleans up. */
export class MongoRateLimitStore implements RateLimitStore {
  async hit(key: string, windowSeconds: number, now: Date): Promise<{ count: number; resetAt: Date }> {
    const windowMs = windowSeconds * 1000;
    const windowStart = Math.floor(now.getTime() / windowMs) * windowMs;
    const resetAt = new Date(windowStart + windowMs);
    const doc = await RateLimitModel.findOneAndUpdate(
      { _id: `${key}:${windowStart}` },
      { $inc: { count: 1 }, $setOnInsert: { key, resetAt, expiresAt: new Date(resetAt.getTime() + 60_000) } },
      { upsert: true, returnDocument: "after", lean: true },
    );
    return { count: doc?.count ?? 1, resetAt };
  }

  async reset(key: string): Promise<void> {
    await RateLimitModel.deleteMany({ key });
  }
}
