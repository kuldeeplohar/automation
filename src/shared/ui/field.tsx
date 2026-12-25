import type { ReactNode } from "react";
import { cn } from "./cn";

interface FieldProps {
  id: string;
  label: ReactNode;
  error?: string;
  hint?: ReactNode;
  /** Live counter such as `1,840 / 2,200`. */
  counter?: ReactNode;
  className?: string;
  children: ReactNode;
}

/** Label, control, hint and error with the ARIA links wired up. Give the control `id`, `aria-describedby={describedBy(id, …)}` and `aria-invalid`. */
export function Field({ id, label, error, hint, counter, className, children }: FieldProps) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {counter ? <span className="text-xs text-muted-foreground tabular-nums">{counter}</span> : null}
      </div>
      {children}
      {hint && !error ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function describedBy(id: string, opts: { error?: string; hint?: unknown }): string | undefined {
  if (opts.error) return `${id}-error`;
  if (opts.hint) return `${id}-hint`;
  return undefined;
}
