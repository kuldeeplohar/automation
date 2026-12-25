import type { ReactNode } from "react";
import { container } from "@/server/container";
import { requireUserPage } from "@/server/session";
import { APP_NAME } from "@/shared/app-name";
import { AppShell } from "../../_components/shell/app-shell";

export default async function UserAppLayout({ children }: { children: ReactNode }) {
  const { user, workspace } = await requireUserPage();
  const { services } = container();
  const [unread, announcement] = await Promise.all([services.notifications.countUnread(workspace.id), services.platform.announcement()]);
  return (
    <AppShell appName={APP_NAME} area="user" unread={unread} announcement={announcement} user={{ name: user.name, email: user.email, isAdmin: user.role === "ADMIN" }}>
      {children}
    </AppShell>
  );
}
