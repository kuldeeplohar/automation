import { CheckCircle2, ChevronRight, Circle } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireUserPage } from "@/server/session";
import type { MessageKey } from "@/shared/i18n/messages";
import { Badge } from "@/shared/ui/badge";
import { PageHeader, Section } from "@/shared/ui/section";

export const metadata: Metadata = { title: "Dashboard" };

const STEPS: Array<{ title: MessageKey; body: MessageKey; href?: string }> = [
  { title: "dashboard.stepConnect", body: "dashboard.stepConnectBody", href: "/app/connections" },
  { title: "dashboard.stepBrand", body: "dashboard.stepBrandBody", href: "/app/brand" },
  { title: "dashboard.stepFirstPost", body: "dashboard.stepFirstPostBody", href: "/app/studio" },
  { title: "dashboard.stepSchedule", body: "dashboard.stepScheduleBody", href: "/app/compose" },
];

const METRIC_LABEL = { posts: "usage.posts", aiText: "usage.aiText", aiImages: "usage.aiImages" } as const;

export default async function DashboardPage() {
  const current = await requireUserPage();
  const actor = await actorForPage(current);
  const [{ t, locale }, usage, connection] = await Promise.all([
    getT(),
    container().services.usage.summary(current.workspace),
    container().services.connections.overview(actor),
  ]);
  const used = (metric: string) => (usage.metrics.find((m) => m.metric === metric)?.used ?? 0) > 0;
  const done: Record<string, boolean> = {
    "dashboard.stepConnect": connection.connection?.status === "ACTIVE",
    "dashboard.stepBrand": !!current.workspace.brandProfile?.businessName,
    "dashboard.stepFirstPost": used("aiText"),
    "dashboard.stepSchedule": used("posts"),
  };
  const nf = new Intl.NumberFormat(locale === "hinglish" ? "en-IN" : "en-IN");

  return (
    <>
      <PageHeader title={t("dashboard.welcome", { name: current.user.name.split(" ")[0] ?? current.user.name })} />

      <Section id="getting-started" title={t("dashboard.gettingStarted")}>
        <ol className="divide-y divide-border rounded-md border border-border bg-surface">
          {STEPS.map((step) => {
            const isDone = done[step.title];
            const body = (
              <>
                {isDone ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-accent" aria-label="Done" /> : <Circle className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />}
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-medium">{t(step.title)}</p>
                  <p className="text-sm text-muted-foreground">{t(step.body)}</p>
                </div>
                {step.href ? <ChevronRight className="size-5 self-center text-muted-foreground" aria-hidden /> : <Badge className="self-start">{t("dashboard.availableSoon")}</Badge>}
              </>
            );
            return (
              <li key={step.title}>
                {step.href ? (
                  <Link href={step.href} className="flex gap-3 p-4 hover:bg-surface-muted">
                    {body}
                  </Link>
                ) : (
                  <div className="flex gap-3 p-4">{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      </Section>

      <Section
        id="usage"
        title={t("dashboard.usageTitle")}
        description={usage.plan ? `${t("dashboard.plan")}: ${usage.plan.name}` : undefined}
      >
        <dl className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(12rem,1fr))]">
          {usage.metrics.map((m) => {
            const pct = m.limit ? Math.min(100, Math.round((m.used / m.limit) * 100)) : 0;
            return (
              <div key={m.metric} className="rounded-md border border-border bg-surface p-4">
                <dt className="text-sm text-muted-foreground">{t(METRIC_LABEL[m.metric])}</dt>
                <dd className="mt-1">
                  <span className="text-xl font-semibold tabular-nums">
                    {nf.format(m.used)} <span className="text-sm font-normal text-muted-foreground">/ {m.limit === null ? t("dashboard.unlimited") : nf.format(m.limit)}</span>
                  </span>
                  {m.limit !== null ? (
                    <div
                      className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-muted"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={pct}
                      aria-label={t(METRIC_LABEL[m.metric])}
                    >
                      <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
                    </div>
                  ) : null}
                </dd>
              </div>
            );
          })}
        </dl>
        {current.user.emailVerifiedAt ? (
          <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
            <CheckCircle2 className="size-4 text-accent" aria-hidden /> {current.user.email}
          </p>
        ) : null}
      </Section>
    </>
  );
}
