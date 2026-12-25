import type { Metadata } from "next";
import { TemplateEditor } from "@/modules/templates/components/template-editor";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireUserPage } from "@/server/session";
import { PageHeader } from "@/shared/ui/section";
import { deleteTemplateAction, saveTemplateAction } from "./actions";

export const metadata: Metadata = { title: "Templates" };

export default async function TemplatesPage() {
  const current = await requireUserPage();
  const actor = await actorForPage(current);
  const [{ t }, templates] = await Promise.all([getT(), container().services.templates.list(actor)]);
  return (
    <>
      <PageHeader title={t("templates.title")} description={t("templates.subtitle")} />
      <TemplateEditor templates={templates.map((x) => ({ id: x.id, name: x.name, body: x.body, defaults: x.defaults }))} save={saveTemplateAction} remove={deleteTemplateAction} />
    </>
  );
}
