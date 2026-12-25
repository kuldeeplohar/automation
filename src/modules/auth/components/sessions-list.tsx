"use client";

import { Laptop, Smartphone } from "lucide-react";
import { useState, useTransition } from "react";
import { useLocale, useT } from "@/shared/i18n/i18n-provider";
import type { ActionResult, ErrorBody } from "@/shared/result";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { ErrorNotice } from "@/shared/ui/error-notice";

interface SessionRow {
  id: string;
  userAgent: string;
  ip: string;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

function describeDevice(ua: string): { label: string; mobile: boolean } {
  if (!ua) return { label: "", mobile: false };
  const mobile = /Mobile|Android|iPhone|iPad/i.test(ua);
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad|iOS/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return { label: os ? `${browser} · ${os}` : browser, mobile };
}

export function SessionsList({
  sessions,
  timezone,
  revokeAction,
  revokeOthersAction,
}: {
  sessions: SessionRow[];
  timezone: string;
  revokeAction: (id: string) => Promise<ActionResult<undefined>>;
  revokeOthersAction: () => Promise<ActionResult<{ count: number }>>;
}) {
  const t = useT();
  const locale = useLocale();
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const fmt = new Intl.DateTimeFormat(locale === "hinglish" ? "en-IN" : "en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: timezone });
  const others = sessions.filter((s) => !s.current);

  const run = (id: string | null, fn: () => Promise<ActionResult<unknown>>) => {
    setError(null);
    setBusyId(id);
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) setError(res.error);
      setBusyId(null);
    });
  };

  return (
    <div className="space-y-4">
      <ErrorNotice error={error} />
      <ul className="divide-y divide-border rounded-md border border-border bg-surface">
        {sessions.map((s) => {
          const device = describeDevice(s.userAgent);
          const Icon = device.mobile ? Smartphone : Laptop;
          return (
            <li key={s.id} className="flex flex-wrap items-center gap-3 p-4">
              <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {device.label || t("settings.unknownDevice")}
                  {s.current ? <Badge tone="accent">{t("settings.thisDevice")}</Badge> : null}
                </p>
                <p className="text-sm text-muted-foreground">
                  {t("settings.lastActive")}: {fmt.format(new Date(s.lastSeenAt))} · {s.ip}
                </p>
              </div>
              {!s.current ? (
                <Button variant="secondary" size="sm" loading={pending && busyId === s.id} onClick={() => run(s.id, () => revokeAction(s.id))}>
                  {t("settings.revoke")}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {others.length > 0 ? (
        <Button variant="secondary" loading={pending && busyId === "all"} onClick={() => run("all", revokeOthersAction)}>
          {t("settings.revokeOthers")}
        </Button>
      ) : (
        <p className="text-sm text-muted-foreground">{t("settings.noOtherSessions")}</p>
      )}
    </div>
  );
}
