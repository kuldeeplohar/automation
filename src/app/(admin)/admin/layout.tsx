import type { ReactNode } from "react";
import { requireAdminPage } from "@/server/session";
import { APP_NAME } from "@/shared/app-name";
import { AppShell } from "../../_components/shell/app-shell";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const { user } = await requireAdminPage();
  return (
    <AppShell appName={`${APP_NAME} Admin`} area="admin" user={{ name: user.name, email: user.email, isAdmin: true }}>
      {children}
    </AppShell>
  );
}
