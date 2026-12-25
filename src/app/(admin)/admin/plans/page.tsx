import type { Metadata } from "next";
import { PlanEditor } from "@/modules/users/components/admin-controls";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireAdminPage } from "@/server/session";
import { PageHeader, Section } from "@/shared/ui/section";
import { savePlanAction } from "../actions";

export const metadata: Metadata = { title: "Plans" };

export default async function AdminPlansPage() {
  const current = await requireAdminPage();
  const actor = await actorForPage(current);
  const [{ t }, plans] = await Promise.all([getT(), container().services.admin.plans(actor)]);
  return (
    <>
      <PageHeader title={t("adminPanel.plans")} />
      <div className="space-y-6">
        {plans.map((p) => (
          <Section key={p.id} id={`plan-${p.slug}`} title={`${p.name} · ${t("adminPanel.workspaces")}: ${p.workspaces}`}>
            <PlanEditor plan={{ slug: p.slug, name: p.name, isDefault: p.isDefault, active: p.active, limits: p.limits }} save={savePlanAction} />
          </Section>
        ))}
        <Section id="new-plan" title={t("adminPanel.newPlan")}>
          <PlanEditor plan={null} save={savePlanAction} />
        </Section>
      </div>
    </>
  );
}
