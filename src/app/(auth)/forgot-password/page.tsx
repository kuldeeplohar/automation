import type { Metadata } from "next";
import { AuthHeading } from "@/modules/auth/components/auth-heading";
import { ForgotPasswordForm } from "@/modules/auth/components/forgot-password-form";
import { getT } from "@/server/i18n";
import { forgotPasswordAction } from "../actions";

export const metadata: Metadata = { title: "Reset password" };

export default async function ForgotPasswordPage() {
  const { t } = await getT();
  return (
    <>
      <AuthHeading title={t("auth.forgotTitle")} subtitle={t("auth.forgotSubtitle")} />
      <ForgotPasswordForm action={forgotPasswordAction} />
    </>
  );
}
