"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useLocale, useT } from "@/shared/i18n/i18n-provider";
import type { MessageKey } from "@/shared/i18n/messages";
import type { ErrorBody } from "@/shared/result";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/shared/ui/dialog";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { Field } from "@/shared/ui/field";
import { PasswordInput } from "@/shared/ui/password-input";
import { Section } from "@/shared/ui/section";
import { CapabilityTable } from "./capability-table";
import type { AccountView, ConnectionActions, ConnectionView } from "./types";

export function ConnectionStatus({ view, accounts, actions, timezone }: { view: ConnectionView; accounts: AccountView[]; actions: ConnectionActions; timezone: string }) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const fmt = new Intl.DateTimeFormat(locale === "hinglish" ? "en-IN" : "en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: timezone });
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const [token, setToken] = useState("");
  const [tokenDone, setTokenDone] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);

  return (
    <div>
      <Section
        id="status"
        title={t("connections.title")}
        actions={<Badge tone={view.status === "ACTIVE" ? "success" : "danger"}>{t(`connections.status_${view.status}` as MessageKey)}</Badge>}
      >
        {view.status === "NEEDS_RECONNECT" ? <Alert tone="danger" className="mb-4">{view.statusReason}</Alert> : null}
        {view.status === "ACTIVE" && view.statusReason ? <Alert tone="warning" className="mb-4">{view.statusReason}</Alert> : null}
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">{t("connections.appIdLabel")}</dt>
            <dd className="font-mono">{view.appId}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("connections.tokenLabel")}</dt>
            <dd className="font-mono">{view.tokenMask}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("connections.expires")}</dt>
            <dd>{view.tokenExpiresAt ? fmt.format(new Date(view.tokenExpiresAt)) : t("connections.never")}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("connections.lastChecked")}</dt>
            <dd>{view.lastCheckedAt ? fmt.format(new Date(view.lastCheckedAt)) : "—"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-muted-foreground">{t("connections.scopesGranted")}</dt>
            <dd className="font-mono text-xs break-words">{view.scopes.join(", ") || "—"}</dd>
          </div>
        </dl>
      </Section>

      <Section id="capabilities" title={t("connections.capabilities")}>
        <CapabilityTable accounts={accounts} actions={actions} />
      </Section>

      <Section id="token" title={t("connections.updateToken")} description={t("connections.updateTokenBody")}>
        <form
          className="max-w-xl space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            setTokenDone(false);
            startTransition(async () => {
              const res = await actions.updateToken({ accessToken: token });
              if (res.ok) {
                setToken("");
                setTokenDone(true);
                router.refresh();
              } else setError(res.error);
            });
          }}
        >
          {tokenDone ? <Alert tone="success">{t("connections.tokenUpdated")}</Alert> : null}
          <ErrorNotice error={error} />
          <Field id="newToken" label={t("connections.token")}>
            <PasswordInput id="newToken" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={pending} disabled={!token}>
              {t("connections.updateToken")}
            </Button>
            <Button variant="secondary" disabled={pending} onClick={() => startTransition(async () => { const r = await actions.goToStep("system-user"); if (r.ok) router.refresh(); else setError(r.error); })}>
              {t("connections.editSetup")}
            </Button>
          </div>
        </form>
      </Section>

      <Section id="disconnect" title={t("connections.disconnect")} description={t("connections.disconnectBody")}>
        <Dialog open={disconnectOpen} onOpenChange={setDisconnectOpen}>
          <DialogTrigger asChild>
            <Button variant="danger">{t("connections.disconnect")}</Button>
          </DialogTrigger>
          <DialogContent title={t("connections.disconnectTitle")} description={t("connections.disconnectBody")}>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="secondary" onClick={() => setDisconnectOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                variant="danger"
                loading={pending}
                onClick={() =>
                  startTransition(async () => {
                    const res = await actions.disconnect();
                    setDisconnectOpen(false);
                    if (res.ok) router.refresh();
                    else setError(res.error);
                  })
                }
              >
                {t("connections.disconnect")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </Section>
    </div>
  );
}
