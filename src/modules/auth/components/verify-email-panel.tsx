"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { useT } from "@/shared/i18n/i18n-provider";
import type { ActionResult, ErrorBody } from "@/shared/result";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";

/**
 * Verification needs a click: email scanners pre-fetch links, so a GET must not
 * consume the token.
 */
export function VerifyEmailPanel({ token, action }: { token: string; action: (token: string) => Promise<ActionResult<undefined>> }) {
  const t = useT();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const [done, setDone] = useState(false);

  if (done) {
    return (
      <div className="space-y-4">
        <Alert tone="success">{t("auth.verifiedBody")}</Alert>
        <Button asChild block>
          <Link href="/login">{t("common.signIn")}</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("auth.verifying")}</p>
      <ErrorNotice error={error} />
      <Button
        block
        loading={pending}
        onClick={() =>
          startTransition(async () => {
            const res = await action(token);
            if (res.ok) setDone(true);
            else setError(res.error);
          })
        }
      >
        {t("auth.verifyButton")}
      </Button>
    </div>
  );
}
