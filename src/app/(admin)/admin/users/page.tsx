import type { Metadata } from "next";
import Link from "next/link";
import { UserRowControls } from "@/modules/users/components/admin-controls";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireAdminPage } from "@/server/session";
import { Badge } from "@/shared/ui/badge";
import { buttonVariants } from "@/shared/ui/button";
import { PageHeader } from "@/shared/ui/section";
import { changePlanAction, setUserStatusAction } from "../actions";

export const metadata: Metadata = { title: "Users" };

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<{ q?: string; cursor?: string }> }) {
  const current = await requireAdminPage();
  const actor = await actorForPage(current);
  const { services } = container();
  const [{ t }, sp] = await Promise.all([getT(), searchParams]);
  const q = typeof sp.q === "string" ? sp.q.slice(0, 100) : "";
  const [page, plans] = await Promise.all([services.admin.users(actor, { search: q || undefined }, { cursor: typeof sp.cursor === "string" ? sp.cursor : null, limit: 25 }), services.admin.plans(actor)]);
  const fmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: current.workspace.timezone });
  return (
    <>
      <PageHeader title={t("adminPanel.users")} />
      <form className="mb-4 flex gap-2" role="search">
        <input name="q" defaultValue={q} placeholder={t("adminPanel.search")} aria-label={t("adminPanel.search")} className="block min-h-11 w-full max-w-sm rounded-md border border-input bg-surface px-3 text-sm" />
        <button type="submit" className={buttonVariants({ variant: "secondary" })}>
          {t("adminPanel.search")}
        </button>
      </form>
      <ul className="divide-y divide-border rounded-md border border-border bg-surface">
        {page.items.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-3 p-3">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{u.email}</p>
              <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge tone={u.role === "ADMIN" ? "accent" : "neutral"}>{u.role}</Badge>
                <Badge tone={u.status === "ACTIVE" ? "success" : "danger"}>{u.status}</Badge>
                {u.planName ?? "—"} · {fmt.format(u.createdAt)}
              </p>
            </div>
            <UserRowControls userId={u.id} status={u.status} planId={u.planId} plans={plans.map((p) => ({ id: p.id, name: p.name }))} isSelf={u.id === actor.userId} setStatus={setUserStatusAction} changePlan={changePlanAction} />
          </li>
        ))}
      </ul>
      {page.nextCursor ? (
        <Link className={`${buttonVariants({ variant: "secondary" })} mt-4`} href={`/admin/users?q=${encodeURIComponent(q)}&cursor=${page.nextCursor}`}>
          {t("media.loadMore")}
        </Link>
      ) : null}
    </>
  );
}
