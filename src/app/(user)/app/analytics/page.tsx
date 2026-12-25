import type { Metadata } from "next";
import Link from "next/link";
import { PostsChart } from "@/modules/analytics/components/posts-chart";
import { INSIGHT_METRICS } from "@/modules/analytics/domain/analytics";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireUserPage } from "@/server/session";
import type { MessageKey } from "@/shared/i18n/messages";
import { Alert } from "@/shared/ui/alert";
import { buttonVariants } from "@/shared/ui/button";
import { PageHeader, Section } from "@/shared/ui/section";

export const metadata: Metadata = { title: "Analytics" };

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const current = await requireUserPage();
  const actor = await actorForPage(current);
  const [{ t }, sp] = await Promise.all([getT(), searchParams]);
  const days = [7, 30, 90].includes(Number(sp.days)) ? Number(sp.days) : 30;
  const data = await container().services.analytics.summary(actor, days);
  const nf = new Intl.NumberFormat("en-IN");
  const fmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: current.workspace.timezone });
  const stats: Array<[MessageKey, number]> = [
    ["analytics.published", data.posts.published],
    ["analytics.failed", data.posts.failed],
    ["analytics.review", data.posts.needsReview],
    ["analytics.inbound", data.messages.inbound],
    ["analytics.outbound", data.messages.outbound],
    ["analytics.automated", data.messages.automated],
    ["analytics.comments", data.messages.comments],
    ["analytics.fired", data.automation.fired],
  ];
  return (
    <>
      <PageHeader
        title={t("analytics.title")}
        actions={
          <nav className="flex gap-1" aria-label={t("analytics.title")}>
            {[7, 30, 90].map((d) => (
              <Link key={d} href={`/app/analytics?days=${d}`} aria-current={d === days ? "page" : undefined} className={buttonVariants({ size: "sm", variant: d === days ? "primary" : "secondary" })}>
                {t("analytics.days", { n: d })}
              </Link>
            ))}
          </nav>
        }
      />
      <dl className="mb-8 grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(9rem,1fr))]">
        {stats.map(([k, v]) => (
          <div key={k} className="rounded-md border border-border bg-surface p-3">
            <dt className="text-xs text-muted-foreground">{t(k)}</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">{nf.format(v)}</dd>
          </div>
        ))}
      </dl>
      <Section id="chart" title={t("analytics.postsChart")}>
        {data.posts.byDay.length ? (
          <PostsChart data={data.posts.byDay} labels={{ facebook: "Facebook", instagram: "Instagram", failed: t("analytics.failed") }} />
        ) : (
          <p className="text-sm text-muted-foreground">{t("analytics.noData")}</p>
        )}
      </Section>
      <Section id="instagram" title={t("analytics.instagram")}>
        {data.instagram.length === 0 ? <p className="text-sm text-muted-foreground">{t("analytics.noData")}</p> : null}
        <div className="grid gap-4 md:grid-cols-2">
          {data.instagram.map((ig) => (
            <div key={ig.accountId} className="space-y-3 rounded-md border border-border bg-surface p-4">
              <p className="font-medium">{ig.label}</p>
              {ig.unavailable ? <Alert tone="warning">{ig.unavailable}</Alert> : null}
              {ig.metrics ? (
                <dl className="grid grid-cols-3 gap-2">
                  {INSIGHT_METRICS.map((m) => (
                    <div key={m}>
                      <dt className="text-xs text-muted-foreground">{t(`analytics.${m}` as MessageKey)}</dt>
                      <dd className="text-lg font-semibold tabular-nums">{nf.format(ig.metrics![m] ?? 0)}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {ig.fetchedAt ? <p className="text-xs text-muted-foreground">{t("analytics.updated", { time: fmt.format(new Date(ig.fetchedAt)) })}</p> : null}
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}
