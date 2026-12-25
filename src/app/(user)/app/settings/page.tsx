import { Download } from "lucide-react";
import type { Metadata } from "next";
import { ChangePasswordForm } from "@/modules/auth/components/change-password-form";
import { DeleteAccountDialog } from "@/modules/auth/components/delete-account-dialog";
import { ProfileForm } from "@/modules/auth/components/profile-form";
import { SessionsList } from "@/modules/auth/components/sessions-list";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { requireUserPage } from "@/server/session";
import { buttonVariants } from "@/shared/ui/button";
import { PageHeader, Section } from "@/shared/ui/section";
import {
  changePasswordAction,
  deleteAccountAction,
  revokeOtherSessionsAction,
  revokeSessionAction,
  updateProfileAction,
} from "./actions";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const current = await requireUserPage();
  const [{ t }, sessions] = await Promise.all([getT(), container().services.auth.listSessions(current.user.id, current.session.id)]);

  return (
    <>
      <PageHeader title={t("settings.title")} />
      <div className="max-w-2xl">
        <Section id="profile" title={t("settings.profile")} description={t("settings.profileBody")}>
          <ProfileForm defaultValues={{ name: current.user.name, locale: current.user.locale }} email={current.user.email} action={updateProfileAction} />
        </Section>

        <Section id="password" title={t("settings.security")} description={t("settings.securityBody")}>
          <ChangePasswordForm action={changePasswordAction} />
        </Section>

        <Section id="sessions" title={t("settings.sessions")} description={t("settings.sessionsBody")}>
          <SessionsList
            sessions={sessions.map((s) => ({
              id: s.id,
              userAgent: s.userAgent,
              ip: s.ip,
              createdAt: s.createdAt.toISOString(),
              lastSeenAt: s.lastSeenAt.toISOString(),
              current: s.current,
            }))}
            timezone={current.workspace.timezone}
            revokeAction={revokeSessionAction}
            revokeOthersAction={revokeOtherSessionsAction}
          />
        </Section>

        <Section id="data" title={t("settings.data")} description={t("settings.dataBody")}>
          <a href="/api/account/export" className={buttonVariants({ variant: "secondary" })} download>
            <Download aria-hidden />
            {t("settings.exportData")}
          </a>
        </Section>

        <Section id="danger" title={t("settings.danger")} description={t("settings.dangerBody")}>
          <DeleteAccountDialog action={deleteAccountAction} />
        </Section>
      </div>
    </>
  );
}
