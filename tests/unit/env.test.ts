import { describe, expect, it } from "vitest";
import { EnvValidationError, parseEnv } from "@/shared/env";

const key = (n: number) => Buffer.alloc(32, n).toString("base64");
const base = {
  APP_URL: "http://localhost:3000/",
  MONGODB_URI: "mongodb://localhost:27017/app?replicaSet=rs0",
  ENCRYPTION_KEYS: `v1:${key(1)}`,
};

describe("parseEnv", () => {
  it("accepts a minimal development config and applies defaults", () => {
    const env = parseEnv({ ...base, NODE_ENV: "development" });
    expect(env.APP_URL).toBe("http://localhost:3000");
    expect(env.META_GRAPH_VERSION).toBe("v26.0");
    expect(env.ENCRYPTION_KEYS.get(1)?.length).toBe(32);
  });

  it("rejects keys that are not 32 bytes, without echoing the value", () => {
    const secret = Buffer.alloc(16, 3).toString("base64");
    try {
      parseEnv({ ...base, ENCRYPTION_KEYS: `v1:${secret}` });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(EnvValidationError);
      expect((err as Error).message).toContain("32 bytes");
      expect((err as Error).message).not.toContain(secret);
    }
  });

  it("rejects an active key version that does not exist", () => {
    expect(() => parseEnv({ ...base, ENCRYPTION_ACTIVE_KEY_VERSION: "3" })).toThrow(/ENCRYPTION_ACTIVE_KEY_VERSION/);
  });

  it("rejects a malformed graph version", () => {
    expect(() => parseEnv({ ...base, META_GRAPH_VERSION: "26" })).toThrow(/META_GRAPH_VERSION/);
  });

  it("requires https and SMTP in production and refuses the dev outbox", () => {
    expect(() => parseEnv({ ...base, NODE_ENV: "production" })).toThrow(/https[\s\S]*SMTP_HOST[\s\S]*S3_BUCKET/);
    expect(() =>
      parseEnv({
        ...base,
        NODE_ENV: "production",
        APP_URL: "https://panel.example.com",
        SMTP_HOST: "smtp.example.com",
        SMTP_PORT: "587",
        MAIL_FROM: "no-reply@example.com",
        MAIL_DEV_OUTBOX: "true",
      }),
    ).toThrow(/MAIL_DEV_OUTBOX/);
  });

  it("supports several versioned keys", () => {
    const env = parseEnv({ ...base, ENCRYPTION_KEYS: `v1:${key(1)}, v2:${key(2)}` });
    expect([...env.ENCRYPTION_KEYS.keys()]).toEqual([1, 2]);
  });
});
