"use client";

import { AlertTriangle } from "lucide-react";
import { useT } from "@/shared/i18n/i18n-provider";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  return (
    <EmptyState
      icon={AlertTriangle}
      title={t("errors.title")}
      body={
        <>
          {t("errors.body")}
          {error.digest ? <span className="mt-2 block font-mono text-xs">{error.digest}</span> : null}
        </>
      }
      action={<Button onClick={reset}>{t("common.tryAgain")}</Button>}
    />
  );
}
