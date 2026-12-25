"use client";

import { AlertTriangle, CheckCircle2, ExternalLink, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { useT } from "@/shared/i18n/i18n-provider";
import type { MessageKey } from "@/shared/i18n/messages";
import type { ActionResult, ErrorBody } from "@/shared/result";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button, buttonVariants } from "@/shared/ui/button";
import { cn } from "@/shared/ui/cn";
import { CopyButton, CopyField } from "@/shared/ui/copy-button";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { Field } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import { PasswordInput } from "@/shared/ui/password-input";
import { WIZARD_STEPS, type WizardStep } from "../domain/connection";
import { FEATURE_DEFINITIONS, FEATURES, requiredPageTasks, requiredScopes, type Feature } from "../domain/features";
import { CapabilityTable } from "./capability-table";
import type { AccountView, ConnectionActions, ConnectionView, WebhookView } from "./types";

const STEP_KEYS: Record<WizardStep, MessageKey> = {
  checklist: "connections.steps_checklist",
  app: "connections.steps_app",
  "system-user": "connections.steps_system-user",
  credentials: "connections.steps_credentials",
  validate: "connections.steps_validate",
  select: "connections.steps_select",
  webhook: "connections.steps_webhook",
  test: "connections.steps_test",
};

function useRun() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const run = <T,>(fn: () => Promise<ActionResult<T>>, onOk?: (data: T) => void) => {
    setError(null);
    startTransition(async () => {
      const res = await fn();
      if (res.ok) {
        onOk?.(res.data);
        router.refresh();
      } else setError(res.error);
    });
  };
  return { pending, error, run, setError };
}

export function ConnectionWizard({
  view,
  accounts,
  webhook,
  actions,
}: {
  view: ConnectionView;
  accounts: AccountView[];
  webhook: WebhookView | null;
  actions: ConnectionActions;
}) {
  const t = useT();
  const index = WIZARD_STEPS.indexOf(view.step);
  const reachedIndex = WIZARD_STEPS.indexOf(view.reached);
  const nav = useRun();

  return (
    <div className="grid gap-6 lg:grid-cols-[14rem_1fr]">
      <nav aria-label={t("connections.title")}>
        <p className="mb-3 text-sm text-muted-foreground lg:hidden">
          {t("connections.stepOf", { n: index + 1, total: WIZARD_STEPS.length })} · {t(STEP_KEYS[view.step])}
        </p>
        <ol className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
          {WIZARD_STEPS.map((step, i) => {
            const done = i < index || (i <= reachedIndex && i !== index);
            const current = i === index;
            return (
              <li key={step} className="shrink-0">
                <button
                  type="button"
                  disabled={i > reachedIndex || i === index || nav.pending}
                  onClick={() => nav.run(() => actions.goToStep(step))}
                  aria-current={current ? "step" : undefined}
                  className={cn(
                    "flex min-h-11 w-full items-center gap-2 rounded-md px-3 text-left text-sm disabled:cursor-default",
                    current ? "bg-accent-soft font-medium text-accent-soft-foreground" : done ? "text-foreground hover:bg-surface-muted" : "text-muted-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs",
                      done ? "border-accent bg-accent text-accent-foreground" : current ? "border-accent" : "border-border",
                    )}
                    aria-hidden
                  >
                    {done ? "✓" : i + 1}
                  </span>
                  <span className="hidden whitespace-nowrap sm:inline">{t(STEP_KEYS[step])}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="min-w-0 rounded-md border border-border bg-surface p-4 sm:p-6">
        <h2 className="mb-4 text-lg font-semibold">{t(STEP_KEYS[view.step])}</h2>
        {view.step === "checklist" && <ChecklistStep view={view} actions={actions} />}
        {view.step === "app" && <AppStep actions={actions} />}
        {view.step === "system-user" && <SystemUserStep view={view} actions={actions} />}
        {view.step === "credentials" && <CredentialsStep view={view} actions={actions} />}
        {view.step === "validate" && <ValidateStep view={view} actions={actions} />}
        {view.step === "select" && <SelectStep view={view} accounts={accounts} actions={actions} />}
        {view.step === "webhook" && <WebhookStep webhook={webhook} actions={actions} />}
        {view.step === "test" && <TestStep accounts={accounts} actions={actions} status={view.status} />}
      </div>
    </div>
  );
}

function StepFooter({ children }: { children: ReactNode }) {
  return <div className="mt-6 flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">{children}</div>;
}

function ChecklistStep({ view, actions }: { view: ConnectionView; actions: ConnectionActions }) {
  const t = useT();
  const { pending, error, run } = useRun();
  const [c, setC] = useState(view.checklist);
  const items: Array<[keyof typeof c, MessageKey]> = [
    ["bmAdmin", "connections.checkBm"],
    ["page", "connections.checkPage"],
    ["igProfessional", "connections.checkIg"],
  ];
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("connections.checklistIntro")}</p>
      <ErrorNotice error={error} />
      <ul className="space-y-2">
        {items.map(([key, label]) => (
          <li key={key}>
            <label className="flex min-h-11 items-start gap-3 text-sm">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[var(--accent)]" checked={c[key]} onChange={(e) => setC({ ...c, [key]: e.target.checked })} />
              {t(label)}
            </label>
          </li>
        ))}
      </ul>
      <StepFooter>
        <Button loading={pending} disabled={!c.bmAdmin || !c.page || !c.igProfessional} onClick={() => run(() => actions.saveChecklist(c))}>
          {t("common.continue")}
        </Button>
      </StepFooter>
    </div>
  );
}

function AppStep({ actions }: { actions: ConnectionActions }) {
  const t = useT();
  const { pending, error, run } = useRun();
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("connections.appIntro")}</p>
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>{t("connections.app1")}</li>
        <li>{t("connections.app2")}</li>
        <li>{t("connections.app3")}</li>
        <li>{t("connections.app4")}</li>
      </ol>
      <div className="flex flex-wrap gap-2">
        <a href="https://developers.facebook.com/apps/" target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "secondary" })}>
          <ExternalLink aria-hidden /> {t("connections.openDashboard")}
        </a>
        <a href="https://business.facebook.com/settings" target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "secondary" })}>
          <ExternalLink aria-hidden /> {t("connections.openBusiness")}
        </a>
      </div>
      <ErrorNotice error={error} />
      <StepFooter>
        <Button loading={pending} onClick={() => run(() => actions.goToStep("system-user"))}>
          {t("connections.appDone")}
        </Button>
      </StepFooter>
    </div>
  );
}

function SystemUserStep({ view, actions }: { view: ConnectionView; actions: ConnectionActions }) {
  const t = useT();
  const { pending, error, run } = useRun();
  const [features, setFeatures] = useState<Feature[]>(view.features);
  const scopes = requiredScopes(features);
  const tasks = requiredPageTasks(features);
  const toggle = (f: Feature) => setFeatures((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f]));

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">{t("connections.suIntro")}</p>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">{t("connections.featuresTitle")}</legend>
        {FEATURES.map((f) => {
          const def = FEATURE_DEFINITIONS[f];
          return (
            <label key={f} className="flex min-h-11 items-start gap-3 rounded-md border border-border p-3 text-sm">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[var(--accent)]" checked={features.includes(f)} onChange={() => toggle(f)} />
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2 font-medium">
                  {def.label}
                  {def.initialState === "NEEDS_ADVANCED_ACCESS" ? <Badge tone="warning">{t("connections.state_NEEDS_ADVANCED_ACCESS")}</Badge> : null}
                  {def.initialState === "UNVERIFIED" ? <Badge>{t("connections.state_UNVERIFIED")}</Badge> : null}
                </span>
                <span className="block text-muted-foreground">{def.description}</span>
              </span>
            </label>
          );
        })}
      </fieldset>

      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>{t("connections.su1")}</li>
        <li>{t("connections.su2")}</li>
        <li>{t("connections.su3")}</li>
        <li>{t("connections.su4")}</li>
      </ol>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium">{t("connections.scopesTitle")}</h3>
          <CopyButton value={scopes.join(",")} label={t("connections.scopesTitle")} />
        </div>
        <ul className="flex flex-wrap gap-2">
          {scopes.map((s) => (
            <li key={s}>
              <code className="rounded bg-surface-muted px-2 py-1 text-xs">{s}</code>
            </li>
          ))}
        </ul>
      </div>
      {tasks.length ? (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">{t("connections.tasksTitle")}</h3>
          <p className="text-sm text-muted-foreground">{tasks.join(", ")}</p>
        </div>
      ) : null}

      <ErrorNotice error={error} />
      <StepFooter>
        <Button loading={pending} disabled={!features.length} onClick={() => run(() => actions.saveFeatures({ features }))}>
          {t("connections.saveFeatures")}
        </Button>
      </StepFooter>
    </div>
  );
}

function CredentialsStep({ view, actions }: { view: ConnectionView; actions: ConnectionActions }) {
  const t = useT();
  const { pending, error, run } = useRun();
  const [appId, setAppId] = useState(view.appId ?? "");
  const [appSecret, setAppSecret] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const fe = error?.fieldErrors ?? {};

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const saved = await actions.saveCredentials({ appId, appSecret, accessToken });
          if (!saved.ok) return saved;
          setAppSecret("");
          setAccessToken("");
          return actions.validate();
        });
      }}
    >
      <p className="text-sm text-muted-foreground">{t("connections.credIntro")}</p>
      {view.appSecretMask ? (
        <Alert tone="info">
          {t("connections.saved")}: {t("connections.appSecret")} {view.appSecretMask} · {t("connections.token")} {view.tokenMask}
        </Alert>
      ) : null}
      <ErrorNotice error={error && !error.fieldErrors ? error : null} />
      <Field id="appId" label={t("connections.appId")} error={fe.appId?.[0]}>
        <Input id="appId" inputMode="numeric" autoComplete="off" value={appId} onChange={(e) => setAppId(e.target.value)} aria-invalid={!!fe.appId} />
      </Field>
      <Field id="appSecret" label={t("connections.appSecret")} error={fe.appSecret?.[0]}>
        <PasswordInput id="appSecret" autoComplete="off" value={appSecret} onChange={(e) => setAppSecret(e.target.value)} aria-invalid={!!fe.appSecret} />
      </Field>
      <Field id="accessToken" label={t("connections.token")} error={fe.accessToken?.[0]}>
        <PasswordInput id="accessToken" autoComplete="off" spellCheck={false} value={accessToken} onChange={(e) => setAccessToken(e.target.value)} aria-invalid={!!fe.accessToken} />
      </Field>
      <StepFooter>
        <Button type="submit" loading={pending} disabled={!appId || !appSecret || !accessToken}>
          {t("connections.saveCreds")}
        </Button>
      </StepFooter>
    </form>
  );
}

function CheckIcon({ status }: { status: "PASS" | "FAIL" | "WARN" }) {
  if (status === "PASS") return <CheckCircle2 className="size-5 shrink-0 text-accent" aria-label="Pass" />;
  if (status === "WARN") return <AlertTriangle className="size-5 shrink-0 text-warning-soft-foreground" aria-label="Warning" />;
  return <XCircle className="size-5 shrink-0 text-danger" aria-label="Fail" />;
}

function ValidateStep({ view, actions }: { view: ConnectionView; actions: ConnectionActions }) {
  const t = useT();
  const { pending, error, run } = useRun();
  const v = view.validation;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("connections.validateIntro")}</p>
      <ErrorNotice error={error} />
      {v ? (
        <>
          <Alert tone={v.passed ? "success" : "danger"}>{v.passed ? t("connections.allPassed") : t("connections.someFailed")}</Alert>
          <ul className="divide-y divide-border rounded-md border border-border">
            {v.checks.map((c) => (
              <li key={c.id} className="flex gap-3 p-3">
                <CheckIcon status={c.status} />
                <div className="min-w-0">
                  <p className="text-sm font-medium">{c.label}</p>
                  <p className="text-sm break-words text-muted-foreground">{c.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <StepFooter>
        <Button variant="secondary" onClick={() => run(() => actions.goToStep("credentials"))} disabled={pending}>
          {t("connections.backToStep")}
        </Button>
        <Button loading={pending} onClick={() => run(actions.validate)}>
          {v ? t("connections.rerun") : t("connections.runChecks")}
        </Button>
      </StepFooter>
    </div>
  );
}

function SelectStep({ view, accounts, actions }: { view: ConnectionView; accounts: AccountView[]; actions: ConnectionActions }) {
  const t = useT();
  const { pending, error, run } = useRun();
  const existing = (platform: "FACEBOOK" | "INSTAGRAM") => accounts.filter((a) => a.platform === platform).map((a) => a.externalId);
  const [pages, setPages] = useState<string[]>(() => existing("FACEBOOK").length ? existing("FACEBOOK") : view.discovered.filter((d) => !d.claimedElsewhere).map((d) => d.pageId));
  const [igs, setIgs] = useState<string[]>(() =>
    existing("INSTAGRAM").length ? existing("INSTAGRAM") : view.discovered.flatMap((d) => (d.instagram && !d.igClaimedElsewhere ? [d.instagram.id] : [])),
  );
  const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("connections.selectIntro")}</p>
      <ErrorNotice error={error} />
      <ul className="space-y-3">
        {view.discovered.map((d) => (
          <li key={d.pageId} className="rounded-md border border-border p-3">
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" className="size-5 shrink-0 accent-[var(--accent)]" disabled={d.claimedElsewhere} checked={pages.includes(d.pageId)} onChange={() => setPages(flip(pages, d.pageId))} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{d.pageName}</span>
                <span className="block text-xs text-muted-foreground">
                  {t("connections.facebookPage")} · {t("connections.tasks")}: {d.tasks.join(", ") || "—"}
                </span>
              </span>
              {d.claimedElsewhere ? <Badge tone="danger">{t("connections.claimed")}</Badge> : null}
            </label>
            {d.instagram ? (
              <label className="mt-2 ml-8 flex min-h-11 items-center gap-3 border-t border-border pt-2">
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-[var(--accent)]"
                  disabled={d.igClaimedElsewhere}
                  checked={igs.includes(d.instagram.id)}
                  onChange={() => setIgs(flip(igs, d.instagram!.id))}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">@{d.instagram.username ?? d.instagram.id}</span>
                  <span className="block text-xs text-muted-foreground">{t("connections.instagram")}</span>
                </span>
                {d.igClaimedElsewhere ? <Badge tone="danger">{t("connections.claimed")}</Badge> : null}
              </label>
            ) : (
              <p className="mt-2 ml-8 text-xs text-muted-foreground">{t("connections.noIg")}</p>
            )}
          </li>
        ))}
      </ul>
      <StepFooter>
        <Button loading={pending} disabled={!pages.length && !igs.length} onClick={() => run(() => actions.selectAssets({ pageIds: pages, instagramIds: igs }))}>
          {t("connections.saveSelection")}
        </Button>
      </StepFooter>
    </div>
  );
}

function WebhookStep({ webhook, actions }: { webhook: WebhookView | null; actions: ConnectionActions }) {
  const t = useT();
  const { pending, error, run } = useRun();
  const [note, setNote] = useState<string | null>(null);
  if (!webhook) return null;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("connections.webhookIntro")}</p>
      <CopyField id="callbackUrl" label={t("connections.callbackUrl")} value={webhook.callbackUrl} />
      <CopyField id="deletionUrl" label={t("connections.deletionUrl")} value={webhook.deletionCallbackUrl} />
      {webhook.verifyToken ? (
        <CopyField id="verifyToken" label={t("connections.verifyToken")} value={webhook.verifyToken} />
      ) : (
        <p className="text-sm">
          {t("connections.verifyToken")}: <span className="font-mono">{webhook.verifyTokenMask}</span>
        </p>
      )}
      <div className="space-y-1">
        <p className="text-sm font-medium">{t("connections.fields")}</p>
        {webhook.pageFields.length ? (
          <p className="font-mono text-sm">{webhook.pageFields.join(", ")}</p>
        ) : (
          <p className="text-sm text-muted-foreground">{t("connections.noFields")}</p>
        )}
      </div>
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>{t("connections.webhook1")}</li>
        <li>{t("connections.webhook2")}</li>
        <li>{t("connections.webhook3")}</li>
      </ol>
      {note ? <Alert tone="success">{note}</Alert> : null}
      <ErrorNotice error={error} />
      <StepFooter>
        {webhook.pageFields.length ? (
          <Button variant="secondary" disabled={pending} onClick={() => run(actions.configureAppWebhook, () => setNote(t("connections.autoConfigured")))}>
            {t("connections.autoConfigure")}
          </Button>
        ) : null}
        <Button loading={pending} onClick={() => run(actions.subscribeWebhooks, (d) => setNote(d.skipped ?? t("connections.subscribed")))}>
          {webhook.pageFields.length ? t("connections.subscribe") : t("connections.skipWebhook")}
        </Button>
      </StepFooter>
    </div>
  );
}

function TestStep({ accounts, actions, status }: { accounts: AccountView[]; actions: ConnectionActions; status: ConnectionView["status"] }) {
  const t = useT();
  const router = useRouter();
  const { pending, error, run } = useRun();
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("connections.testIntro")}</p>
      <ErrorNotice error={error} />
      {status === "ACTIVE" ? <CapabilityTable accounts={accounts} actions={actions} /> : null}
      <StepFooter>
        {status === "ACTIVE" ? (
          <Button variant="secondary" onClick={() => router.push("/app")}>
            {t("connections.finish")}
          </Button>
        ) : null}
        <Button loading={pending} onClick={() => run(actions.runTest)}>
          {t("connections.runTest")}
        </Button>
      </StepFooter>
    </div>
  );
}
