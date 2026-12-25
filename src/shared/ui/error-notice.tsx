"use client";

import type { ErrorBody } from "@/shared/result";
import { useT } from "@/shared/i18n/i18n-provider";
import { Alert } from "@/shared/ui/alert";

/** Shows a mapped error with its request id, for support. */
export function ErrorNotice({ error }: { error: ErrorBody["error"] | null | undefined }) {
  const t = useT();
  if (!error) return null;
  return (
    <Alert tone="danger">
      <p>{error.message}</p>
      {error.code === "INTERNAL" ? (
        <p className="mt-1 text-xs opacity-80">
          {t("common.requestId")}: <span className="font-mono">{error.requestId}</span>
        </p>
      ) : null}
    </Alert>
  );
}
