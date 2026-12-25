import type { Metadata } from "next";
import Link from "next/link";
import { RequeueButton } from "@/modules/users/components/admin-controls";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireAdminPage } from "@/server/session";
import { Badge } from "@/shared/ui/badge";
import { buttonVariants } from "@/shared/ui/button";
import { PageHeader } from "@/shared/ui/section";
import { requeueJobAction } from "../actions";

export const metadata: Metadata = { title: "Jobs" };
const STATUSES = ["DEAD", "FAILED", "QUEUED", "RUNNING", "PAUSED"] as const;

export default async function AdminJobsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const current = await requireAdminPage();
  const actor = await actorForPage(current);
  const [{ t }, sp] = await Promise.all([getT(), searchParams]);
  const status = (STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as (typeof STATUSES)[number]) : "DEAD";
  const data = await container().services.admin.jobs(actor, status, { limit: 50 });
  const fmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "short", timeStyle: "short", timeZone: current.workspace.timezone });
  return (
    <>
      <PageHeader title={t("adminPanel.jobs")} />
      <nav className="mb-4 flex flex-wrap gap-2" aria-label={t("adminPanel.jobs")}>
        {STATUSES.map((s) => (
          <Link key={s} href={`/admin/jobs?status=${s}`} aria-current={s === status ? "page" : undefined} className={buttonVariants({ size: "sm", variant: s === status ? "primary" : "secondary" })}>
            {`${s} (${data.counts[s] ?? 0})`}
          </Link>
        ))}
      </nav>
      <ul className="divide-y divide-border rounded-md border border-border bg-surface text-sm">
        {data.list.items.map((j) => (
          <li key={j.id} className="flex flex-wrap items-center gap-3 p-3">
            <Badge>{j.type}</Badge>
            <span className="text-muted-foreground">
              {t("adminPanel.attempts")}: {j.attempts}/{j.maxAttempts} · {t("adminPanel.runAt")}: {fmt.format(j.runAt)}
            </span>
            {j.lastError ? <span className="min-w-0 flex-1 truncate text-danger">{j.lastError.message}</span> : <span className="flex-1" />}
            {status === "DEAD" || status === "FAILED" ? <RequeueButton jobId={j.id} requeue={requeueJobAction} /> : null}
          </li>
        ))}
      </ul>
    </>
  );
}
