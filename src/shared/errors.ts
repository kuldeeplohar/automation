/**
 * Typed domain errors. Services throw these; `toErrorBody` in
 * `src/shared/http/error-mapper.ts` turns them into the public error shape.
 */

export type FieldErrors = Record<string, string[]>;

export type ErrorCode =
  | "VALIDATION_FAILED"
  | "UNAUTHENTICATED"
  | "INVALID_CREDENTIALS"
  | "EMAIL_NOT_VERIFIED"
  | "ACCOUNT_SUSPENDED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "QUOTA_EXCEEDED"
  | "TOKEN_INVALID"
  | "CSRF_REJECTED"
  | "CONFIGURATION"
  | "FEATURE_LOCKED"
  | "EXTERNAL_SERVICE"
  | "INTERNAL";

export abstract class DomainError extends Error {
  abstract readonly code: ErrorCode;
  abstract readonly status: number;
  /** Safe to show to the end user. */
  readonly publicMessage: string;
  readonly fieldErrors?: FieldErrors;

  constructor(publicMessage: string, options?: { fieldErrors?: FieldErrors; cause?: unknown }) {
    super(publicMessage, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = new.target.name;
    this.publicMessage = publicMessage;
    if (options?.fieldErrors) this.fieldErrors = options.fieldErrors;
  }
}

export class ValidationError extends DomainError {
  readonly code = "VALIDATION_FAILED" as const;
  readonly status = 422;
  constructor(message = "Please check the highlighted fields.", fieldErrors?: FieldErrors) {
    super(message, fieldErrors ? { fieldErrors } : undefined);
  }
}

export class UnauthenticatedError extends DomainError {
  readonly code = "UNAUTHENTICATED" as const;
  readonly status = 401;
  constructor(message = "Please sign in to continue.") {
    super(message);
  }
}

export class InvalidCredentialsError extends DomainError {
  readonly code = "INVALID_CREDENTIALS" as const;
  readonly status = 401;
  constructor(message = "Email or password is incorrect.") {
    super(message);
  }
}

export class EmailNotVerifiedError extends DomainError {
  readonly code = "EMAIL_NOT_VERIFIED" as const;
  readonly status = 403;
  constructor(message = "Please verify your email address first.") {
    super(message);
  }
}

export class AccountSuspendedError extends DomainError {
  readonly code = "ACCOUNT_SUSPENDED" as const;
  readonly status = 403;
  constructor(message = "This account is suspended. Contact support for help.") {
    super(message);
  }
}

export class ForbiddenError extends DomainError {
  readonly code = "FORBIDDEN" as const;
  readonly status = 403;
  constructor(message = "You do not have permission to do this.") {
    super(message);
  }
}

export class NotFoundError extends DomainError {
  readonly code = "NOT_FOUND" as const;
  readonly status = 404;
  constructor(message = "We could not find that.") {
    super(message);
  }
}

export class ConflictError extends DomainError {
  readonly code = "CONFLICT" as const;
  readonly status = 409;
  constructor(message = "This conflicts with existing data.", fieldErrors?: FieldErrors) {
    super(message, fieldErrors ? { fieldErrors } : undefined);
  }
}

export class RateLimitedError extends DomainError {
  readonly code = "RATE_LIMITED" as const;
  readonly status = 429;
  constructor(
    public readonly retryAfterSeconds: number,
    message = "Too many attempts. Please wait a little and try again.",
  ) {
    super(message);
  }
}

export class QuotaExceededError extends DomainError {
  readonly code = "QUOTA_EXCEEDED" as const;
  readonly status = 402;
  constructor(message = "You have reached your plan limit for this.") {
    super(message);
  }
}

export class TokenInvalidError extends DomainError {
  readonly code = "TOKEN_INVALID" as const;
  readonly status = 400;
  constructor(message = "This link is invalid or has expired. Please request a new one.") {
    super(message);
  }
}

export class CsrfRejectedError extends DomainError {
  readonly code = "CSRF_REJECTED" as const;
  readonly status = 403;
  constructor(message = "This request was blocked for security reasons. Reload the page and try again.") {
    super(message);
  }
}

export class ConfigurationError extends DomainError {
  readonly code = "CONFIGURATION" as const;
  readonly status = 500;
  constructor(message = "The server is not configured correctly.") {
    super(message);
  }
}

/** A Meta feature is not available for this account (scope, task, access level or untested). */
export class FeatureLockedError extends DomainError {
  readonly code = "FEATURE_LOCKED" as const;
  readonly status = 403;
  constructor(message: string) {
    super(message);
  }
}

/** A third-party service (Meta, OpenAI, storage) refused or failed; the message is safe to show. */
export class ExternalServiceError extends DomainError {
  readonly code = "EXTERNAL_SERVICE" as const;
  readonly status = 502;
  constructor(
    message: string,
    public readonly details: { retryable: boolean; fix?: string; traceId?: string | null } = { retryable: false },
  ) {
    super(message);
  }
}

export function isDomainError(err: unknown): err is DomainError {
  return err instanceof DomainError;
}
