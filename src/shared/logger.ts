import pino, { type Logger } from "pino";

/**
 * Structured logger. Every object passed to the logger is deep-redacted:
 * secrets, tokens, cookies and message bodies never reach the log output.
 */

const SENSITIVE_KEYS = new Set(
  [
    "password",
    "newpassword",
    "currentpassword",
    "passwordhash",
    "token",
    "tokenhash",
    "accesstoken",
    "access_token",
    "refreshtoken",
    "pagetoken",
    "usertoken",
    "systemusertoken",
    "appsecret",
    "app_secret",
    "appsecret_proof",
    "secret",
    "clientsecret",
    "verifytoken",
    "verify_token",
    "apikey",
    "api_key",
    "openai_api_key",
    "authorization",
    "cookie",
    "set-cookie",
    "x-hub-signature-256",
    "signed_request",
    "body",
    "text",
    "messagebody",
    "caption",
    "encrypted",
    "ciphertext",
    "s3_secret_access_key",
    "smtp_pass",
  ].map((k) => k.toLowerCase()),
);

const TOKEN_PATTERNS: RegExp[] = [
  /EAA[A-Za-z0-9]{20,}/g, // Meta access tokens
  /IG[A-Za-z0-9]{30,}/g, // Instagram tokens
  /sk-[A-Za-z0-9_-]{16,}/g, // OpenAI keys
  /enc:v\d+:[A-Za-z0-9_\-:]+/g, // our own ciphertext
  /(access_token|appsecret_proof|token|client_secret)=[^&\s"]+/gi,
];

export const REDACTED = "[REDACTED]";

export function redactString(value: string): string {
  let out = value;
  for (const pattern of TOKEN_PATTERNS) {
    out = out.replace(pattern, (match) => {
      const eq = match.indexOf("=");
      return eq > 0 && /^[a-z_]+=/i.test(match) ? `${match.slice(0, eq + 1)}${REDACTED}` : REDACTED;
    });
  }
  return out;
}

export function redact(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (depth > 8) return "[Truncated]";
  if (typeof value === "string") return redactString(value);
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return "[Circular]";
  seen.add(value);

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
      stack: value.stack ? redactString(value.stack) : undefined,
      ...(("code" in value && typeof value.code !== "object") ? { code: value.code } : {}),
    };
  }
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1, seen));
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return `[Buffer ${value.length} bytes]`;

  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SENSITIVE_KEYS.has(key.toLowerCase()) ? REDACTED : redact(inner, depth + 1, seen);
  }
  return out;
}

function createLogger(): Logger {
  const level = process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "test" ? "silent" : "info");
  return pino({
    level,
    base: { service: process.env.SERVICE_NAME ?? "web" },
    timestamp: pino.stdTimeFunctions.isoTime,
    messageKey: "msg",
    formatters: {
      level: (label) => ({ level: label }),
      log: (obj) => redact(obj) as Record<string, unknown>,
    },
    hooks: {
      logMethod(args, method) {
        const redacted = args.map((arg) => (typeof arg === "string" ? redactString(arg) : arg)) as Parameters<
          typeof method
        >;
        method.apply(this, redacted);
      },
    },
  });
}

const globalForLogger = globalThis as unknown as { __appLogger?: Logger };

export const logger: Logger = globalForLogger.__appLogger ?? createLogger();
if (process.env.NODE_ENV !== "production") globalForLogger.__appLogger = logger;
