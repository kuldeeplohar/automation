"use client";

import { CheckCircle2, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useT } from "@/shared/i18n/i18n-provider";
import type { ActionResult, ErrorBody } from "@/shared/result";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { Field } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import { PasswordInput } from "@/shared/ui/password-input";

type Models = { textModel: string; bulkModel: string; imageModel: string; moderationModel: string };

export function AiSettingsForm({
  settings,
  save,
  test,
}: {
  settings: Models & { keyMask: string | null; keySource: string };
  save: (input: Models & { apiKey: string }) => Promise<ActionResult<undefined>>;
  test: () => Promise<ActionResult<{ ok: boolean; checks: Array<{ label: string; ok: boolean; detail: string }> }>>;
}) {
  const t = useT();
  const router = useRouter();
  const [m, setM] = useState<Models>({ textModel: settings.textModel, bulkModel: settings.bulkModel, imageModel: settings.imageModel, moderationModel: settings.moderationModel });
  const [apiKey, setApiKey] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const [checks, setChecks] = useState<Array<{ label: string; ok: boolean; detail: string }> | null>(null);
  const fe = error?.fieldErrors ?? {};
  const field = (key: keyof Models, label: string) => (
    <Field id={key} label={label} error={fe[key]?.[0]}>
      <Input id={key} value={m[key]} onChange={(e) => setM({ ...m, [key]: e.target.value })} spellCheck={false} />
    </Field>
  );
  return (
    <div className="max-w-xl space-y-4">
      <ErrorNotice error={error && !error.fieldErrors ? error : null} />
      {field("textModel", t("aiAdmin.textModel"))}
      {field("bulkModel", t("aiAdmin.bulkModel"))}
      {field("imageModel", t("aiAdmin.imageModel"))}
      {field("moderationModel", t("aiAdmin.moderationModel"))}
      <Field id="apiKey" label={`${t("aiAdmin.apiKey")}${settings.keyMask ? ` (${settings.keyMask}, ${t("aiAdmin.source")}: ${settings.keySource})` : ""}`} hint={t("aiAdmin.keyHint")}>
        <PasswordInput id="apiKey" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button
          loading={pending}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const res = await save({ ...m, apiKey });
              if (res.ok) {
                setApiKey("");
                router.refresh();
              } else setError(res.error);
            })
          }
        >
          {t("aiAdmin.save")}
        </Button>
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const res = await test();
              if (res.ok) setChecks(res.data.checks);
              else setError(res.error);
            })
          }
        >
          {t("aiAdmin.test")}
        </Button>
      </div>
      {checks ? (
        <Alert tone={checks.every((c) => c.ok) ? "success" : "danger"}>
          <ul className="space-y-1">
            {checks.map((c) => (
              <li key={c.label} className="flex items-start gap-2">
                {c.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-label="OK" /> : <XCircle className="mt-0.5 size-4 shrink-0" aria-label="Failed" />}
                <span>
                  <span className="font-medium">{c.label}:</span> {c.detail}
                </span>
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}
    </div>
  );
}
