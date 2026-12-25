import type { Metadata } from "next";
import Link from "next/link";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireAdminPage } from "@/server/session";
import { buttonVariants } from "@/shared/ui/button";
import { PageHeader } from "@/shared/ui/section";

export const metadata: Metadata = { title: "Audit log" };

export default async function AdminAuditPage({ searchParams }: { searchParams: Promise<{ action?: string; cursor?: string }> }) {
  const current = await requireAdminPage();
  const actor = await actorForPage(current);
  const [{ t }, sp] = await Promise.all([getT(), searchParams]);
  const action = typeof sp.action === "string" && /^[a-z_.]{1,80}$/.test(sp.action) ? sp.action : undefined;
  const page = await container().services.admin.audit(actor, { action }, { cursor: typeof sp.cursor === "string" ? sp.cursor : null, limit: 50 });
  const fmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "short", timeStyle: "medium", timeZone: current.workspace.timezone });
  return (
    <>
      <PageHeader title={t("adminPanel.audit")} />
      <form className="mb-4 flex gap-2" role="search">
        <input name="action" defaultValue={action ?? ""} placeholder="auth.login" aria-label={t("adminPanel.filter")} className="block min-h-11 w-full max-w-sm rounded-md border border-input bg-surface px-3 font-mono text-sm" />
        <button type="submit" className={buttonVariants({ variant: "secondary" })}>
          {t("adminPanel.filter")}
        </button>
      </form>
      <div className="overflow-x-auto rounded-md border border-border bg-surface">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface-muted text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">{t("adminPanel.time")}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t("adminPanel.action")}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t("adminPanel.actor")}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t("adminPanel.target")}</th>
              <th scope="col" className="px-3 py-2 font-medium">IP</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {page.items.map((l) => (
              <tr key={l.id}>
                <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{fmt.format(l.createdAt)}</td>
                <td className="px-3 py-2 font-mono text-xs">{l.action}</td>
                <td className="px-3 py-2 font-mono text-xs">{l.actorId ?? "system"}</td>
                <td className="px-3 py-2 font-mono text-xs">{l.target ? `${l.target.type}:${l.target.id}` : "—"}</td>
                <td className="px-3 py-2 font-mono text-xs">{l.ip ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {page.nextCursor ? (
        <Link className={`${buttonVariants({ variant: "secondary" })} mt-4`} href={`/admin/audit?${action ? `action=${action}&` : ""}cursor=${page.nextCursor}`}>
          {t("media.loadMore")}
        </Link>
      ) : null}
    </>
  );
}
