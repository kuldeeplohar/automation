import type { Metadata } from "next";
import { AnnouncementForm, FlagsForm } from "@/modules/users/components/admin-controls";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireAdminPage } from "@/server/session";
import { PageHeader, Section } from "@/shared/ui/section";
import { saveAnnouncementAction, saveFlagsAction } from "../actions";

export const metadata: Metadata = { title: "Feature flags" };

export default async function AdminFlagsPage() {
  const current = await requireAdminPage();
  const actor = await actorForPage(current);
  const { services } = container();
  const [{ t }, flags, announcement] = await Promise.all([getT(), services.platform.flags(), services.platform.adminAnnouncement(actor)]);
  return (
    <>
      <PageHeader title={t("adminPanel.flags")} />
      <Section id="flags" title={t("adminPanel.flags")} description={t("adminPanel.flagsHint")}>
        <FlagsForm flags={flags} save={saveFlagsAction} />
      </Section>
      <Section id="announcement" title={t("adminPanel.announcement")}>
        <AnnouncementForm value={announcement} save={saveAnnouncementAction} />
      </Section>
    </>
  );
}
