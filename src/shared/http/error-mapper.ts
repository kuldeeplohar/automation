import { z } from "zod";
import { isDomainError, RateLimitedError } from "../errors";
import { logger } from "../logger";
import type { ErrorBody } from "../result";
import { zodFieldErrors } from "../validation/zod";

export interface MappedError {
  status: number;
  body: ErrorBody;
  headers: Record<string, string>;
}

/** The only place that turns thrown errors into the public error shape. */
export function mapError(err: unknown, requestId: string, context?: Record<string, unknown>): MappedError {
  if (isDomainError(err)) {
    const headers: Record<string, string> = {};
    if (err instanceof RateLimitedError) headers["Retry-After"] = String(err.retryAfterSeconds);
    if (err.status >= 500) logger.error({ err, requestId, ...context }, "Domain error");
    return {
      status: err.status,
      headers,
      body: {
        error: {
          code: err.code,
          message: err.publicMessage,
          ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}),
          requestId,
        },
      },
    };
  }
  if (err instanceof z.ZodError) {
    return {
      status: 422,
      headers: {},
      body: {
        error: {
          code: "VALIDATION_FAILED",
          message: "Please check the highlighted fields.",
          fieldErrors: zodFieldErrors(err),
          requestId,
        },
      },
    };
  }
  logger.error({ err, requestId, ...context }, "Unhandled error");
  return {
    status: 500,
    headers: {},
    body: {
      error: {
        code: "INTERNAL",
        message: "Something went wrong on our side. Please try again. If it keeps happening, share this request ID with support.",
        requestId,
      },
    },
  };
}
