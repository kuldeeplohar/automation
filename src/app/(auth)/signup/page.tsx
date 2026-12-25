import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthHeading } from "@/modules/auth/components/auth-heading";
import { SignUpForm } from "@/modules/auth/components/signup-form";
import { getT } from "@/server/i18n";
import { getCurrentUser } from "@/server/session";
import { signUpAction } from "../actions";

export const metadata: Metadata = { title: "Create account" };

export default async function SignUpPage() {
  const [current, { t }] = await Promise.all([getCurrentUser().catch(() => null), getT()]);
  if (current) redirect("/app");
  return (
    <>
      <AuthHeading title={t("auth.signupTitle")} subtitle={t("auth.signupSubtitle")} />
      <SignUpForm signUpAction={signUpAction} />
    </>
  );
}
