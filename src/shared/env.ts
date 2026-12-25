import { z } from "zod";

/**
 * Environment validation. Parsed lazily (so `next build` works without
 * secrets) and validated at server start in `src/instrumentation.ts`.
 */

const optionalString = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .optional();

const booleanString = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((v) => v === "true" || v === "1");

/** `v1:<base64 32 bytes>,v2:<base64 32 bytes>` */
const encryptionKeys = z
  .string()
  .trim()
  .min(1, "ENCRYPTION_KEYS is required")
  .transform((raw, ctx) => {
    const keys = new Map<number, Buffer>();
    for (const part of raw.split(",").map((p) => p.trim()).filter(Boolean)) {
      const match = /^v(\d{1,4}):([A-Za-z0-9+/=_-]+)$/.exec(part);
      if (!match) {
        ctx.addIssue({ code: "custom", message: "Each key must look like v1:<base64>" });
        return z.NEVER;
      }
      const version = Number(match[1]);
      const key = Buffer.from(match[2]!, match[2]!.includes("-") || match[2]!.includes("_") ? "base64url" : "base64");
      if (key.length !== 32) {
        ctx.addIssue({ code: "custom", message: `Key v${version} must decode to exactly 32 bytes` });
        return z.NEVER;
      }
      if (keys.has(version)) {
        ctx.addIssue({ code: "custom", message: `Key version v${version} is listed twice` });
        return z.NEVER;
      }
      keys.set(version, key);
    }
    if (keys.size === 0) {
      ctx.addIssue({ code: "custom", message: "ENCRYPTION_KEYS has no keys" });
      return z.NEVER;
    }
    return keys;
  });

const baseSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url({ protocol: /^https?$/ }).transform((u) => u.replace(/\/+$/, "")),
  MONGODB_URI: z.string().trim().min(1, "MONGODB_URI is required"),
  ENCRYPTION_KEYS: encryptionKeys,
  ENCRYPTION_ACTIVE_KEY_VERSION: z.coerce.number().int().positive().optional(),
  META_GRAPH_VERSION: z
    .string()
    .regex(/^v\d+\.\d+$/, "META_GRAPH_VERSION must look like v26.0")
    .default("v26.0"),
  OPENAI_API_KEY: optionalString,
  /** Optional OpenAI-compatible base URL (tests, proxies). */
  OPENAI_BASE_URL: optionalString,
  S3_ENDPOINT: optionalString,
  S3_REGION: optionalString,
  S3_BUCKET: optionalString,
  S3_ACCESS_KEY_ID: optionalString,
  S3_SECRET_ACCESS_KEY: optionalString,
  MEDIA_PUBLIC_URL: optionalString,
  /** Development only: where uploads are stored when S3 is not configured (outside the project folder). */
  DEV_MEDIA_DIR: optionalString,
  /** Optional path to an ffprobe binary; defaults to the bundled ffprobe-static. */
  FFPROBE_PATH: optionalString,
  /** Identifies this worker process in job locks. */
  WORKER_ID: optionalString,
  SMTP_HOST: optionalString,
  SMTP_PORT: z.coerce.number().int().positive().optional(),
  SMTP_USER: optionalString,
  SMTP_PASS: optionalString,
  MAIL_FROM: optionalString,
  /** Number of trusted reverse proxies in front of the app (for client IP). */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  /** Development only: write emails to .dev-mail/ instead of sending. */
  MAIL_DEV_OUTBOX: booleanString,
});

const envSchema = baseSchema.superRefine((env, ctx) => {
  if (env.ENCRYPTION_ACTIVE_KEY_VERSION && !env.ENCRYPTION_KEYS.has(env.ENCRYPTION_ACTIVE_KEY_VERSION)) {
    ctx.addIssue({
      code: "custom",
      path: ["ENCRYPTION_ACTIVE_KEY_VERSION"],
      message: "ENCRYPTION_ACTIVE_KEY_VERSION does not match any key in ENCRYPTION_KEYS",
    });
  }
  if (env.NODE_ENV === "production") {
    if (!env.APP_URL.startsWith("https://")) {
      ctx.addIssue({ code: "custom", path: ["APP_URL"], message: "APP_URL must use https in production" });
    }
    for (const key of ["SMTP_HOST", "SMTP_PORT", "MAIL_FROM"] as const) {
      if (!env[key]) {
        ctx.addIssue({ code: "custom", path: [key], message: `${key} is required in production` });
      }
    }
    for (const key of ["S3_BUCKET", "S3_REGION", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const) {
      if (!env[key]) ctx.addIssue({ code: "custom", path: [key], message: `${key} is required in production (media storage)` });
    }
    if (env.MEDIA_PUBLIC_URL && !env.MEDIA_PUBLIC_URL.startsWith("https://")) {
      ctx.addIssue({ code: "custom", path: ["MEDIA_PUBLIC_URL"], message: "MEDIA_PUBLIC_URL must be https: Meta only fetches media over HTTPS" });
    }
    if (env.MAIL_DEV_OUTBOX) {
      ctx.addIssue({ code: "custom", path: ["MAIL_DEV_OUTBOX"], message: "MAIL_DEV_OUTBOX cannot be used in production" });
    }
  }
});

export type Env = z.output<typeof envSchema>;

export class EnvValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid environment variables:\n  - ${issues.join("\n  - ")}`);
    this.name = "EnvValidationError";
  }
}

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    // Only the variable name and the problem are reported, never the value.
    throw new EnvValidationError(
      result.error.issues.map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`),
    );
  }
  return result.data;
}

let cached: Env | undefined;

export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

/** Test helper. */
export function resetEnvCache(): void {
  cached = undefined;
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}
