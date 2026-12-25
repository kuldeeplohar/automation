"use client";

import { Link2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useT } from "@/shared/i18n/i18n-provider";
import type { ActionResult, ErrorBody } from "@/shared/result";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { ErrorNotice } from "@/shared/ui/error-notice";

export function StartConnection({ start }: { start: () => Promise<ActionResult<undefined>> }) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  return (
    <div className="rounded-md border border-border bg-surface">
      <ErrorNotice error={error} />
      <EmptyState
        icon={Link2}
        title={t("connections.start")}
        body={t("connections.startBody")}
        action={
          <Button
            loading={pending}
            onClick={() =>
              startTransition(async () => {
                const res = await start();
                if (res.ok) router.refresh();
                else setError(res.error);
              })
            }
          >
            {t("connections.start")}
          </Button>
        }
      />
    </div>
  );
}
