"use client";

import { Pause, Play } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { PostFormat } from "@/modules/media/domain/media-rules";
import { useT } from "@/shared/i18n/i18n-provider";
import type { MessageKey } from "@/shared/i18n/messages";
import type { ActionResult, ErrorBody } from "@/shared/result";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { Field } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import type { AutopilotInput } from "../schemas/autopilot.schemas";

interface View {
  enabled: boolean;
  paused: boolean;
  topics: string[];
  days: number[];
  times: string[];
  targets: Array<{ socialAccountId: string; format: PostFormat }>;
  mode: "REQUIRE_APPROVAL" | "AUTO_PUBLISH";
  dailyCap: number;
  language: string | null;
  nextSlot: string | null;
  lastError: string | null;
}

export function AutopilotForm({
  config,
  accounts,
  save,
  setPaused,
}: {
  config: View;
  accounts: Array<{ id: string; platform: "FACEBOOK" | "INSTAGRAM"; label: string }>;
  save: (input: AutopilotInput) => Promise<ActionResult<undefined>>;
  setPaused: (paused: boolean) => Promise<ActionResult<undefined>>;
}) {
  const t = useT();
  const router = useRouter();
  const [c, setC] = useState({ ...config, topicsText: config.topics.join("\n"), timesText: config.times.join(", ") });
  const [confirmAuto, setConfirmAuto] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const [saved, setSaved] = useState(false);
  const days = t("autopilot.dayNames").split(",");
  const fe = error?.fieldErrors ?? {};
  const targetFormat = (a: { id: string; platform: "FACEBOOK" | "INSTAGRAM" }) => c.targets.find((x) => x.socialAccountId === a.id)?.format ?? null;

  const toggleTarget = (a: { id: string; platform: "FACEBOOK" | "INSTAGRAM" }) =>
    setC((cur) => ({
      ...cur,
      targets: cur.targets.some((x) => x.socialAccountId === a.id) ? cur.targets.filter((x) => x.socialAccountId !== a.id) : [...cur.targets, { socialAccountId: a.id, format: a.platform === "INSTAGRAM" ? "IG_IMAGE" : "FB_POST" }],
    }));

  return (
    <div className="max-w-2xl space-y-6">
      <ErrorNotice error={error && !error.fieldErrors ? error : null} />
      {config.enabled ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface p-4">
          <div className="space-y-1 text-sm">
            <p className="flex items-center gap-2 font-medium">
              {t("autopilot.title")} {config.paused ? <Badge tone="warning">{t("autopilot.paused")}</Badge> : <Badge tone="success">ON</Badge>}
            </p>
            {config.nextSlot ? (
              <p className="text-muted-foreground">
                {t("autopilot.next")}: {config.nextSlot}
              </p>
            ) : null}
            {config.lastError ? (
              <p className="text-danger">
                {t("autopilot.lastError")}: {config.lastError}
              </p>
            ) : null}
          </div>
          <Button
            variant={config.paused ? "primary" : "secondary"}
            loading={pending}
            onClick={() =>
              startTransition(async () => {
                const res = await setPaused(!config.paused);
                if (res.ok) router.refresh();
                else setError(res.error);
              })
            }
          >
            {config.paused ? <Play aria-hidden /> : <Pause aria-hidden />} {config.paused ? t("autopilot.resume") : t("autopilot.pause")}
          </Button>
        </div>
      ) : null}

      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={c.enabled} onChange={(e) => setC({ ...c, enabled: e.target.checked })} />
        {t("autopilot.enabled")}
      </label>

      <Field id="topics" label={t("autopilot.topics")} hint={t("autopilot.topicsHint")} error={fe.topics?.[0]}>
        <textarea id="topics" rows={5} className="block w-full rounded-md border border-input bg-surface p-3 text-base sm:text-sm" value={c.topicsText} onChange={(e) => setC({ ...c, topicsText: e.target.value })} />
      </Field>

      <fieldset>
        <legend className="mb-2 text-sm font-medium">{t("autopilot.days")}</legend>
        <div className="flex flex-wrap gap-2">
          {days.map((d, i) => (
            <Button key={d} size="sm" variant={c.days.includes(i) ? "primary" : "secondary"} aria-pressed={c.days.includes(i)} onClick={() => setC({ ...c, days: c.days.includes(i) ? c.days.filter((x) => x !== i) : [...c.days, i] })}>
              {d}
            </Button>
          ))}
        </div>
        {fe.days ? <p className="mt-1 text-sm text-danger">{fe.days[0]}</p> : null}
      </fieldset>

      <Field id="times" label={t("autopilot.times")} hint={t("autopilot.timesHint")} error={Object.entries(fe).find(([k]) => k.startsWith("times"))?.[1]?.[0]}>
        <Input id="times" value={c.timesText} onChange={(e) => setC({ ...c, timesText: e.target.value })} />
      </Field>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">{t("autopilot.targets")}</legend>
        {accounts.map((a) => {
          const fmt = targetFormat(a);
          return (
            <div key={a.id} className="flex flex-wrap items-center gap-3">
              <label className="flex min-h-11 flex-1 items-center gap-2 text-sm">
                <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={!!fmt} onChange={() => toggleTarget(a)} />
                {a.label}
              </label>
              {fmt ? (
                <select
                  aria-label={`Format: ${a.label}`}
                  className="min-h-11 rounded-md border border-input bg-surface px-3 text-sm"
                  value={fmt}
                  onChange={(e) => setC({ ...c, targets: c.targets.map((x) => (x.socialAccountId === a.id ? { ...x, format: e.target.value as PostFormat } : x)) })}
                >
                  {(a.platform === "INSTAGRAM" ? (["IG_IMAGE", "IG_STORY"] as PostFormat[]) : (["FB_POST"] as PostFormat[])).map((f) => (
                    <option key={f} value={f}>
                      {t(`composer.fmt_${f}` as MessageKey)}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
          );
        })}
        {fe.targets ? <p className="text-sm text-danger">{fe.targets[0]}</p> : null}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">{t("autopilot.mode")}</legend>
        {(["REQUIRE_APPROVAL", "AUTO_PUBLISH"] as const).map((m) => (
          <label key={m} className="flex min-h-11 items-center gap-3 text-sm">
            <input type="radio" name="mode" className="size-5 accent-[var(--accent)]" checked={c.mode === m} onChange={() => setC({ ...c, mode: m })} />
            {m === "REQUIRE_APPROVAL" ? t("autopilot.modeApproval") : t("autopilot.modeAuto")}
          </label>
        ))}
        {c.mode === "AUTO_PUBLISH" ? (
          <div className="space-y-3 rounded-md border border-border bg-warning-soft p-3 text-warning-soft-foreground">
            <label className="flex min-h-11 items-start gap-3 text-sm">
              <input type="checkbox" className="mt-0.5 size-5 accent-[var(--accent)]" checked={confirmAuto} onChange={(e) => setConfirmAuto(e.target.checked)} />
              {t("autopilot.confirmAuto")}
            </label>
            {fe.confirmAutoPublish ? <p className="text-sm text-danger">{fe.confirmAutoPublish[0]}</p> : null}
            <Field id="cap" label={t("autopilot.dailyCap")}>
              <Input id="cap" type="number" min={1} max={10} value={c.dailyCap} onChange={(e) => setC({ ...c, dailyCap: Number(e.target.value) })} className="max-w-24" />
            </Field>
          </div>
        ) : null}
      </fieldset>

      {saved ? <Alert tone="success">{t("autopilot.saved")}</Alert> : null}
      <Button
        loading={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            setSaved(false);
            const res = await save({
              enabled: c.enabled,
              topics: c.topicsText.split("\n").map((x) => x.trim()).filter(Boolean),
              days: c.days,
              times: c.timesText.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean),
              targets: c.targets,
              mode: c.mode,
              dailyCap: c.dailyCap,
              language: (c.language as AutopilotInput["language"]) ?? null,
              confirmAutoPublish: c.mode === "AUTO_PUBLISH" ? confirmAuto : undefined,
            });
            if (res.ok) {
              setSaved(true);
              router.refresh();
            } else setError(res.error);
          })
        }
      >
        {t("autopilot.save")}
      </Button>
    </div>
  );
}
