import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthHeading } from "@/modules/auth/components/auth-heading";
import { LoginForm } from "@/modules/auth/components/login-form";
import { getT } from "@/server/i18n";
import { getCurrentUser } from "@/server/session";
import { loginAction, resendVerificationAction } from "../actions";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reason?: string }> }) {
  const [{ next, reason }, current, { t }] = await Promise.all([searchParams, getCurrentUser().catch(() => null), getT()]);
  if (current) redirect(current.user.role === "ADMIN" ? "/admin" : "/app");
  return (
    <>
      <AuthHeading title={t("auth.loginTitle")} subtitle={t("auth.loginSubtitle")} />
      <LoginForm
        next={typeof next === "string" ? next : undefined}
        notice={reason === "expired" ? t("auth.sessionExpired") : undefined}
        loginAction={loginAction}
        resendAction={resendVerificationAction}
      />
    </>
  );
}
