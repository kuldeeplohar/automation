"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { useT } from "@/shared/i18n/i18n-provider";
import { Button } from "./button";

export function CopyButton({ value, label }: { value: string; label?: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          /* clipboard blocked; the value is still selectable */
        }
      }}
      aria-label={label ? `${t("common.copy")} ${label}` : t("common.copy")}
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      <span aria-live="polite">{copied ? t("common.copied") : t("common.copy")}</span>
    </Button>
  );
}

/** A read-only value with a copy button, for URLs, tokens and scope lists. */
export function CopyField({ id, label, value }: { id: string; label: string; value: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          readOnly
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          className="block min-h-11 w-full min-w-0 rounded-md border border-input bg-surface-muted px-3 font-mono text-sm"
        />
        <CopyButton value={value} label={label} />
      </div>
    </div>
  );
}
