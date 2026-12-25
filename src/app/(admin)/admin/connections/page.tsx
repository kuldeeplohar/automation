import type { Metadata } from "next";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireAdminPage } from "@/server/session";
import { Badge } from "@/shared/ui/badge";
import { PageHeader } from "@/shared/ui/section";

export const metadata: Metadata = { title: "Connection health" };

export default async function AdminConnectionsPage() {
  const current = await requireAdminPage();
  const actor = await actorForPage(current);
  const [{ t }, data] = await Promise.all([getT(), container().services.admin.connectionHealth(actor)]);
  const fmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "short", timeStyle: "short", timeZone: current.workspace.timezone });
  return (
    <>
      <PageHeader title={t("adminPanel.connections")} description={t("adminPanel.noSecrets")} />
      <p className="mb-4 flex flex-wrap gap-2 text-sm">
        {Object.entries(data.counts).map(([k, v]) => (
          <Badge key={k} tone={k === "ACTIVE" ? "success" : k === "NEEDS_RECONNECT" ? "danger" : "neutral"}>{`${k}: ${v}`}</Badge>
        ))}
      </p>
      <div className="overflow-x-auto rounded-md border border-border bg-surface">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface-muted text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Workspace</th>
              <th scope="col" className="px-3 py-2 font-medium">App</th>
              <th scope="col" className="px-3 py-2 font-medium">Status</th>
              <th scope="col" className="px-3 py-2 font-medium">Accounts</th>
              <th scope="col" className="px-3 py-2 font-medium">Checked</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {data.list.map((c) => (
              <tr key={c.connectionId}>
                <td className="px-3 py-2 font-mono text-xs">{c.workspaceId}</td>
                <td className="px-3 py-2 font-mono text-xs">{c.appId ?? "—"}</td>
                <td className="px-3 py-2">
                  <Badge tone={c.status === "ACTIVE" ? "success" : c.status === "NEEDS_RECONNECT" ? "danger" : "neutral"}>{c.status}</Badge>
                  {c.statusReason ? <span className="ml-2 text-xs text-muted-foreground">{c.statusReason}</span> : null}
                </td>
                <td className="px-3 py-2 tabular-nums">{c.accounts}</td>
                <td className="px-3 py-2 text-muted-foreground">{c.lastCheckedAt ? fmt.format(c.lastCheckedAt) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
