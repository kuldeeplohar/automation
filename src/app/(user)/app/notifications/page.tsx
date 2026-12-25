import { Bell } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { requireUserPage } from "@/server/session";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { PageHeader } from "@/shared/ui/section";
import { markAllReadAction } from "./actions";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const current = await requireUserPage();
  const [{ t }, page] = await Promise.all([getT(), container().services.notifications.list(current.workspace.id, { limit: 100 })]);
  const fmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: current.workspace.timezone });
  return (
    <>
      <PageHeader
        title={t("notifications.title")}
        actions={
          page.items.some((n) => !n.readAt) ? (
            <form action={async () => {
              "use server";
              await markAllReadAction();
            }}>
              <Button type="submit" variant="secondary">
                {t("notifications.markAll")}
              </Button>
            </form>
          ) : null
        }
      />
      {page.items.length === 0 ? (
        <EmptyState icon={Bell} title={t("notifications.empty")} />
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border bg-surface">
          {page.items.map((n) => (
            <li key={n.id} className="flex flex-wrap items-start gap-3 p-4">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="flex items-center gap-2 font-medium">
                  {!n.readAt ? <Badge tone="accent">new</Badge> : null}
                  {n.title}
                </p>
                <p className="text-sm text-muted-foreground">{n.body}</p>
                <p className="text-xs text-muted-foreground">{fmt.format(n.createdAt)}</p>
              </div>
              {n.link?.startsWith("/app") ? (
                <Link href={n.link} className="text-sm text-accent underline-offset-4 hover:underline">
                  {t("notifications.open")}
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
