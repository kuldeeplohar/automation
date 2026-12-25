"use client";

import { Lock } from "lucide-react";
import { useState } from "react";
import { useT } from "@/shared/i18n/i18n-provider";
import type { MessageKey } from "@/shared/i18n/messages";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/shared/ui/dialog";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { ErrorBody } from "@/shared/result";
import { FEATURE_DEFINITIONS, type CapabilityState, type Feature } from "../domain/features";
import type { AccountView, ConnectionActions } from "./types";

const LIVE_TEST_FEATURES: Feature[] = ["MESSENGER", "IG_MESSAGES", "IG_COMMENT_WEBHOOKS"];

const STATE_TONE: Record<CapabilityState, "success" | "danger" | "warning" | "neutral"> = {
  AVAILABLE: "success",
  MISSING_SCOPE: "danger",
  BLOCKED: "danger",
  NEEDS_ADVANCED_ACCESS: "warning",
  UNVERIFIED: "neutral",
};

export function CapabilityTable({ accounts, actions }: { accounts: AccountView[]; actions: ConnectionActions }) {
  const t = useT();
  return (
    <div className="space-y-4">
      {accounts.map((account) => (
        <section key={account.id} aria-label={account.name} className="rounded-md border border-border">
          <header className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
            <span className="font-medium">{account.platform === "INSTAGRAM" && account.username ? `@${account.username}` : account.name}</span>
            <Badge>{account.platform === "INSTAGRAM" ? t("connections.instagram") : t("connections.facebookPage")}</Badge>
          </header>
          <ul className="divide-y divide-border">
            {account.capabilities.map((cap) => {
              const def = FEATURE_DEFINITIONS[cap.feature];
              return (
                <li key={cap.feature} className="space-y-2 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      {cap.state !== "AVAILABLE" ? <Lock className="size-4 text-muted-foreground" aria-hidden /> : null}
                      {def.label}
                    </span>
                    <Badge tone={STATE_TONE[cap.state]}>{t(`connections.state_${cap.state}` as MessageKey)}</Badge>
                  </div>
                  {cap.state !== "AVAILABLE" ? <p className="text-sm text-muted-foreground">{cap.reason}</p> : null}
                  {cap.state !== "AVAILABLE" && def.reviewChecklist ? (
                    <details className="text-sm">
                      <summary className="cursor-pointer py-1 font-medium text-accent">{t("connections.reviewChecklist")}</summary>
                      <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
                        {def.reviewChecklist.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ol>
                    </details>
                  ) : null}
                  {cap.state === "NEEDS_ADVANCED_ACCESS" && !cap.declared ? <DeclareDialog accountId={account.id} feature={cap.feature} actions={actions} /> : null}
                  {cap.state === "UNVERIFIED" && LIVE_TEST_FEATURES.includes(cap.feature) ? <LiveTestDialog accountId={account.id} feature={cap.feature} running={cap.testRunning} actions={actions} /> : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function DeclareDialog({ accountId, feature, actions }: { accountId: string; feature: Feature; actions: ConnectionActions }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm">
          {t("connections.declareApproved")}
        </Button>
      </DialogTrigger>
      <DialogContent title={t("connections.declareTitle")} description={t("connections.declareBody")}>
        <div className="space-y-4">
          <ErrorNotice error={error} />
          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[var(--accent)]" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            {t("connections.declareConfirm")}
          </label>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              loading={pending}
              disabled={!confirmed}
              onClick={() =>
                startTransition(async () => {
                  const res = await actions.declareAdvancedAccess({ accountId, feature, confirm: true });
                  if (res.ok) {
                    setOpen(false);
                    router.refresh();
                  } else setError(res.error);
                })
              }
            >
              {t("connections.declareSubmit")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function LiveTestDialog({ accountId, feature, running, actions }: { accountId: string; feature: Feature; running: boolean; actions: ConnectionActions }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  if (running) return <p className="text-sm text-accent">{t("connections.testRunning")}</p>;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm">
          {t("connections.startTest")}
        </Button>
      </DialogTrigger>
      <DialogContent title={t("connections.startTest")} description={FEATURE_DEFINITIONS[feature].unlockHint}>
        <div className="space-y-4">
          <ErrorNotice error={error} />
          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[var(--accent)]" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            {t("connections.testConfirm")}
          </label>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              loading={pending}
              disabled={!confirmed}
              onClick={() =>
                startTransition(async () => {
                  const res = await actions.startLiveTest({ accountId, feature, confirmNoRole: true });
                  if (res.ok) {
                    setOpen(false);
                    router.refresh();
                  } else setError(res.error);
                })
              }
            >
              {t("connections.startTest")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
