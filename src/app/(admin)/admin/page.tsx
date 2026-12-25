import type { Metadata } from "next";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireAdminPage } from "@/server/session";
import { Badge } from "@/shared/ui/badge";
import { PageHeader, Section } from "@/shared/ui/section";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminOverviewPage() {
  const current = await requireAdminPage();
  const actor = await actorForPage(current);
  const [{ t }, data] = await Promise.all([getT(), container().services.adminOverview.overview(actor)]);
  const fmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: current.workspace.timezone });
  const nf = new Intl.NumberFormat("en-IN");

  const stats = [
    { label: t("admin.activeUsers"), value: data.users.active },
    { label: t("admin.suspendedUsers"), value: data.users.suspended },
    { label: t("admin.newThisWeek"), value: data.users.newThisWeek },
  ];

  return (
    <>
      <PageHeader title={t("admin.title")} />
      <dl className="mb-8 grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(10rem,1fr))]">
        {stats.map((s) => (
          <div key={s.label} className="rounded-md border border-border bg-surface p-4">
            <dt className="text-sm text-muted-foreground">{s.label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{nf.format(s.value)}</dd>
          </div>
        ))}
      </dl>

      <Section id="recent-users" title={t("admin.recentUsers")}>
        {/* Table on wide screens, stacked rows on phones. */}
        <div className="overflow-hidden rounded-md border border-border bg-surface">
          <table className="hidden w-full text-left text-sm md:table">
            <thead className="bg-surface-muted text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">{t("common.email")}</th>
                <th scope="col" className="px-4 py-2 font-medium">{t("admin.role")}</th>
                <th scope="col" className="px-4 py-2 font-medium">{t("admin.status")}</th>
                <th scope="col" className="px-4 py-2 font-medium">{t("admin.joined")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.recentUsers.map((u) => (
                <tr key={u.id}>
                  <td className="max-w-xs truncate px-4 py-3">{u.email}</td>
                  <td className="px-4 py-3"><Badge tone={u.role === "ADMIN" ? "accent" : "neutral"}>{u.role}</Badge></td>
                  <td className="px-4 py-3"><Badge tone={u.status === "ACTIVE" ? "success" : "danger"}>{u.status}</Badge></td>
                  <td className="px-4 py-3 text-muted-foreground">{fmt.format(u.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="divide-y divide-border md:hidden">
            {data.recentUsers.map((u) => (
              <li key={u.id} className="space-y-1 p-4">
                <p className="truncate font-medium">{u.email}</p>
                <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <Badge tone={u.role === "ADMIN" ? "accent" : "neutral"}>{u.role}</Badge>
                  <Badge tone={u.status === "ACTIVE" ? "success" : "danger"}>{u.status}</Badge>
                  {fmt.format(u.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </Section>

      <Section id="recent-audit" title={t("admin.recentAudit")}>
        {data.recentAudit.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("admin.noActivity")}</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border bg-surface text-sm">
            {data.recentAudit.map((log) => (
              <li key={log.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span className="font-mono text-xs">{log.action}</span>
                <span className="text-muted-foreground">{fmt.format(log.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
