import { RateLimitedError } from "../errors";

export interface RateLimitRule {
  /** Logical bucket, e.g. "login:ip". */
  name: string;
  limit: number;
  windowSeconds: number;
}

export interface RateLimitStore {
  /** Atomically add one hit; returns the count in the current window and when it resets. */
  hit(key: string, windowSeconds: number, now: Date): Promise<{ count: number; resetAt: Date }>;
  reset(key: string): Promise<void>;
}

export class RateLimiter {
  constructor(private readonly store: RateLimitStore, private readonly now: () => Date = () => new Date()) {}

  /** Throws RateLimitedError when any of the given rule/subject pairs is over its limit. */
  async consume(checks: Array<{ rule: RateLimitRule; subject: string }>): Promise<void> {
    const now = this.now();
    for (const { rule, subject } of checks) {
      const key = `${rule.name}:${subject.toLowerCase()}`;
      const { count, resetAt } = await this.store.hit(key, rule.windowSeconds, now);
      if (count > rule.limit) {
        throw new RateLimitedError(Math.max(1, Math.ceil((resetAt.getTime() - now.getTime()) / 1000)));
      }
    }
  }

  async reset(rule: RateLimitRule, subject: string): Promise<void> {
    await this.store.reset(`${rule.name}:${subject.toLowerCase()}`);
  }
}

export const RATE_LIMITS = {
  loginIp: { name: "login:ip", limit: 20, windowSeconds: 15 * 60 },
  loginEmail: { name: "login:email", limit: 8, windowSeconds: 15 * 60 },
  signupIp: { name: "signup:ip", limit: 5, windowSeconds: 60 * 60 },
  resetIp: { name: "reset:ip", limit: 10, windowSeconds: 60 * 60 },
  resetEmail: { name: "reset:email", limit: 3, windowSeconds: 60 * 60 },
  verifyResendUser: { name: "verify-resend:user", limit: 3, windowSeconds: 60 * 60 },
  passwordChangeUser: { name: "password-change:user", limit: 5, windowSeconds: 15 * 60 },
  accountDangerUser: { name: "account-danger:user", limit: 5, windowSeconds: 60 * 60 },
  exportUser: { name: "export:user", limit: 5, windowSeconds: 60 * 60 },
  aiUser: { name: "ai:user", limit: 30, windowSeconds: 60 },
  uploadUser: { name: "upload:user", limit: 60, windowSeconds: 60 * 60 },
  connectionTestUser: { name: "connection-test:user", limit: 10, windowSeconds: 10 * 60 },
} satisfies Record<string, RateLimitRule>;
