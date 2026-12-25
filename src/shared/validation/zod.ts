import type { z, ZodType } from "zod";
import { ValidationError, type FieldErrors } from "../errors";

export function zodFieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.map(String).join(".") : "_form";
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

/** Parse untrusted input or throw a ValidationError with per-field messages. */
export function parseInput<S extends ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) throw new ValidationError(undefined, zodFieldErrors(result.error));
  return result.data;
}
