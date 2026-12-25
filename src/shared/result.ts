import type { ErrorCode, FieldErrors } from "./errors";

/** The one public error shape returned by every API route and Server Action. */
export interface ErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    fieldErrors?: FieldErrors;
    requestId: string;
  };
}

export type ActionResult<T = undefined> = { ok: true; data: T } | ({ ok: false } & ErrorBody);

export function ok<T>(data: T): ActionResult<T>;
export function ok(): ActionResult<undefined>;
export function ok<T>(data?: T): ActionResult<T | undefined> {
  return { ok: true, data };
}
