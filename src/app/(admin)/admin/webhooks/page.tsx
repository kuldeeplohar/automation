import type { Metadata } from "next";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireAdminPage } from "@/server/session";
import { PageHeader, Section } from "@/shared/ui/section";

export const metadata: Metadata = { title: "Webhook health" };

export default async function AdminWebhooksPage() {
  const current = await requireAdminPage();
  const actor = await actorForPage(current);
  const [{ t }, data] = await Promise.all([getT(), container().services.admin.webhookHealth(actor)]);
  const block = (counts: Record<string, number>) => (
    <dl className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(9rem,1fr))]">
      {["RECEIVED", "PROCESSED", "IGNORED", "FAILED"].map((k) => (
        <div key={k} className="rounded-md border border-border bg-surface p-3">
          <dt className="text-xs text-muted-foreground">{t(`adminPanel.wh_${k}` as "adminPanel.wh_RECEIVED")}</dt>
          <dd className="text-xl font-semibold tabular-nums">{counts[k] ?? 0}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <>
      <PageHeader title={t("adminPanel.webhooks")} />
      <Section id="day" title={t("adminPanel.last24h")}>
        {block(data.day)}
      </Section>
      <Section id="week" title={t("adminPanel.last7d")}>
        {block(data.week)}
      </Section>
    </>
  );
}
