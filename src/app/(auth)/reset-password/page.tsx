import type { Metadata } from "next";
import Link from "next/link";
import { AuthHeading } from "@/modules/auth/components/auth-heading";
import { ResetPasswordForm } from "@/modules/auth/components/reset-password-form";
import { getT } from "@/server/i18n";
import { Alert } from "@/shared/ui/alert";
import { resetPasswordAction } from "../actions";

export const metadata: Metadata = { title: "Choose a new password", referrer: "no-referrer" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const [{ token }, { t }] = await Promise.all([searchParams, getT()]);
  return (
    <>
      <AuthHeading title={t("auth.resetTitle")} />
      {typeof token === "string" && token.length >= 20 ? (
        <ResetPasswordForm token={token} action={resetPasswordAction} />
      ) : (
        <div className="space-y-4">
          <Alert tone="danger">{t("auth.missingToken")}</Alert>
          <Link href="/forgot-password" className="text-sm text-accent underline underline-offset-4">
            {t("auth.sendResetLink")}
          </Link>
        </div>
      )}
    </>
  );
}
