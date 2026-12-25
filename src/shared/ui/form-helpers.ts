"use client";

import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import type { FieldErrors } from "@/shared/errors";

/** Put server-side field errors next to their fields; returns true if any matched. */
export function applyFieldErrors<T extends FieldValues>(setError: UseFormSetError<T>, fieldErrors: FieldErrors | undefined, fields: readonly string[]): boolean {
  if (!fieldErrors) return false;
  let matched = false;
  for (const [key, messages] of Object.entries(fieldErrors)) {
    if (fields.includes(key) && messages[0]) {
      setError(key as Path<T>, { type: "server", message: messages[0] });
      matched = true;
    }
  }
  return matched;
}
