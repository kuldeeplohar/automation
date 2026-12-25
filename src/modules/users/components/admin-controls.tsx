"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useT } from "@/shared/i18n/i18n-provider";
import type { ActionResult, ErrorBody } from "@/shared/result";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { Field } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";

type R = Promise<ActionResult<undefined>>;

function useAct() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const run = (fn: () => R) =>
    startTransition(async () => {
      setError(null);
      const res = await fn();
      if (res.ok) router.refresh();
      else setError(res.error);
    });
  return { pending, error, run };
}

export function UserRowControls({ userId, status, planId, plans, isSelf, setStatus, changePlan }: { userId: string; status: string; planId: string | null; plans: Array<{ id: string; name: string }>; isSelf: boolean; setStatus: (id: string, s: "ACTIVE" | "SUSPENDED") => R; changePlan: (id: string, planId: string) => R }) {
  const t = useT();
  const { pending, error, run } = useAct();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label={t("adminPanel.changePlan")} className="min-h-9 rounded-md border border-input bg-surface px-2 text-sm" value={planId ?? ""} disabled={pending || !planId} onChange={(e) => run(() => changePlan(userId, e.target.value))}>
        {plans.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      {!isSelf ? (
        <Button size="sm" variant={status === "ACTIVE" ? "secondary" : "primary"} disabled={pending} onClick={() => run(() => setStatus(userId, status === "ACTIVE" ? "SUSPENDED" : "ACTIVE"))}>
          {status === "ACTIVE" ? t("adminPanel.suspend") : t("adminPanel.reactivate")}
        </Button>
      ) : null}
      {error ? <span className="text-xs text-danger">{error.message}</span> : null}
    </div>
  );
}

export function RequeueButton({ jobId, requeue }: { jobId: string; requeue: (id: string) => R }) {
  const t = useT();
  const { pending, error, run } = useAct();
  return (
    <span className="flex items-center gap-2">
      <Button size="sm" variant="secondary" loading={pending} onClick={() => run(() => requeue(jobId))}>
        {t("adminPanel.requeue")}
      </Button>
      {error ? <span className="text-xs text-danger">{error.message}</span> : null}
    </span>
  );
}

const LIMIT_KEYS = ["accounts", "postsPerMonth", "aiTextPerMonth", "aiImagesPerMonth", "automations", "storageBytes"] as const;
const MB = 1024 * 1024;
/** Storage is kept in bytes but edited in MB. */
const toInput = (k: (typeof LIMIT_KEYS)[number], v: number | null) => (v === null ? "" : k === "storageBytes" ? Math.round(v / MB) : v);
const fromInput = (k: (typeof LIMIT_KEYS)[number], v: string) => (v === "" ? null : k === "storageBytes" ? Math.round(Number(v) * MB) : Number(v));
type PlanForm = { slug: string; name: string; isDefault: boolean; active: boolean; limits: Record<(typeof LIMIT_KEYS)[number], number | null> };

export function PlanEditor({ plan, save }: { plan: PlanForm | null; save: (input: Record<string, unknown>) => R }) {
  const t = useT();
  const { pending, error, run } = useAct();
  const [p, setP] = useState<PlanForm>(plan ?? { slug: "", name: "", isDefault: false, active: true, limits: { accounts: 2, postsPerMonth: 30, aiTextPerMonth: 50, aiImagesPerMonth: 10, automations: 3, storageBytes: 500 * 1024 * 1024 } });
  return (
    <div className="space-y-3 rounded-md border border-border bg-surface p-4">
      <ErrorNotice error={error} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`slug-${plan?.slug ?? "new"}`} label={t("adminPanel.slug")}>
          <Input id={`slug-${plan?.slug ?? "new"}`} value={p.slug} disabled={!!plan} onChange={(e) => setP({ ...p, slug: e.target.value })} />
        </Field>
        <Field id={`name-${plan?.slug ?? "new"}`} label={t("adminPanel.name")}>
          <Input id={`name-${plan?.slug ?? "new"}`} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
        </Field>
        {LIMIT_KEYS.map((k) => (
          <Field key={k} id={`${k}-${plan?.slug ?? "new"}`} label={t(`adminPanel.limit_${k}` as "adminPanel.limit_accounts")} hint={t("adminPanel.limitsHint")}>
            <Input
              id={`${k}-${plan?.slug ?? "new"}`}
              type="number"
              min={0}
              value={toInput(k, p.limits[k])}
              onChange={(e) => setP({ ...p, limits: { ...p.limits, [k]: fromInput(k, e.target.value) } })}
            />
          </Field>
        ))}
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={p.isDefault} onChange={(e) => setP({ ...p, isDefault: e.target.checked })} />
          {t("adminPanel.isDefault")}
        </label>
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={p.active} onChange={(e) => setP({ ...p, active: e.target.checked })} />
          {t("adminPanel.active")}
        </label>
      </div>
      <Button loading={pending} onClick={() => run(() => save(p))}>
        {t("adminPanel.savePlan")}
      </Button>
    </div>
  );
}

export function FlagsForm({ flags, save }: { flags: Record<string, boolean>; save: (input: Record<string, boolean>) => R }) {
  const t = useT();
  const { pending, error, run } = useAct();
  const [f, setF] = useState(flags);
  return (
    <div className="space-y-3">
      <ErrorNotice error={error} />
      {Object.keys(f).map((k) => (
        <label key={k} className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />
          {t(`adminPanel.flag_${k}` as "adminPanel.flag_publishing")}
        </label>
      ))}
      <Button loading={pending} onClick={() => run(() => save(f))}>
        {t("adminPanel.save")}
      </Button>
    </div>
  );
}

export function AnnouncementForm({ value, save }: { value: { title: string; body: string; tone: "info" | "warning"; active: boolean; expiresAt: string | null } | null; save: (input: { title: string; body: string; tone: "info" | "warning"; active: boolean; expiresAt: string | null }) => R }) {
  const t = useT();
  const { pending, error, run } = useAct();
  const [a, setA] = useState(value ?? { title: "", body: "", tone: "info" as const, active: false, expiresAt: null });
  const [saved, setSaved] = useState(false);
  return (
    <div className="max-w-xl space-y-3">
      <ErrorNotice error={error} />
      <Field id="ann-title" label={t("adminPanel.annTitle")}>
        <Input id="ann-title" value={a.title} onChange={(e) => setA({ ...a, title: e.target.value })} />
      </Field>
      <Field id="ann-body" label={t("adminPanel.annBody")}>
        <Input id="ann-body" value={a.body} onChange={(e) => setA({ ...a, body: e.target.value })} />
      </Field>
      <div className="flex flex-wrap gap-3">
        <select aria-label={t("adminPanel.tone")} className="min-h-11 rounded-md border border-input bg-surface px-3 text-sm" value={a.tone} onChange={(e) => setA({ ...a, tone: e.target.value as "info" | "warning" })}>
          <option value="info">{t("adminPanel.tone_info")}</option>
          <option value="warning">{t("adminPanel.tone_warning")}</option>
        </select>
        <Input aria-label={t("adminPanel.annExpires")} type="datetime-local" className="max-w-60" value={a.expiresAt ? a.expiresAt.slice(0, 16) : ""} onChange={(e) => setA({ ...a, expiresAt: e.target.value ? new Date(e.target.value).toISOString() : null })} />
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={a.active} onChange={(e) => setA({ ...a, active: e.target.checked })} />
          {t("adminPanel.annActive")}
        </label>
      </div>
      {saved ? <Alert tone="success">OK</Alert> : null}
      <Button loading={pending} onClick={() => run(async () => { const r = await save(a); if (r.ok) setSaved(true); return r; })}>
        {t("adminPanel.save")}
      </Button>
    </div>
  );
}
