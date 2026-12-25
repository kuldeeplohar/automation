import type { Metadata } from "next";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireUserPage } from "@/server/session";
import type { MessageKey } from "@/shared/i18n/messages";
import { PageHeader, Section } from "@/shared/ui/section";

export const metadata: Metadata = { title: "Usage" };

const mb = (b: number) => `${Math.round((b / (1024 * 1024)) * 10) / 10} MB`;

export default async function UsagePage() {
  const current = await requireUserPage();
  const actor = await actorForPage(current);
  const { services } = container();
  const [{ t }, usage, storage, accounts, rules] = await Promise.all([
    getT(),
    services.usage.summary(current.workspace),
    services.media.usage(actor),
    services.connections.overview(actor),
    services.automations.list(actor),
  ]);
  const limits = usage.plan?.limits;
  const rows: Array<{ label: string; used: number; limit: number | null; fmt?: (n: number) => string }> = [
    ...usage.metrics.map((m) => ({ label: t(`usage.${m.metric}` as MessageKey), used: m.used, limit: m.limit })),
    { label: t("usagePage.accounts"), used: accounts.accounts.filter((a) => a.status !== "REMOVED").length, limit: limits?.accounts ?? null },
    { label: t("usagePage.automations"), used: rules.length, limit: limits?.automations ?? null },
    { label: t("usagePage.storage"), used: storage.usedBytes, limit: storage.limitBytes, fmt: mb },
  ];
  return (
    <>
      <PageHeader title={t("usagePage.title")} description={`${t("usagePage.plan")}: ${usage.plan?.name ?? "—"}`} />
      <Section id="usage" title={t("usagePage.title")} description={t("usagePage.resets", { tz: current.workspace.timezone })}>
        <ul className="max-w-2xl space-y-4">
          {rows.map((r) => {
            const pct = r.limit ? Math.min(100, Math.round((r.used / r.limit) * 100)) : 0;
            const f = r.fmt ?? ((n: number) => new Intl.NumberFormat("en-IN").format(n));
            return (
              <li key={r.label}>
                <div className="flex justify-between text-sm">
                  <span>{r.label}</span>
                  <span className="tabular-nums text-muted-foreground">{r.limit === null ? `${f(r.used)} · ${t("usagePage.unlimited")}` : t("usagePage.of", { used: f(r.used), limit: f(r.limit) })}</span>
                </div>
                {r.limit !== null ? (
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-muted" role="progressbar" aria-label={r.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                    <div className={pct >= 90 ? "h-full bg-danger" : "h-full bg-accent"} style={{ width: `${pct}%` }} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </Section>
    </>
  );
}
