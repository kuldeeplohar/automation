import type { Metadata } from "next";
import { AuthHeading } from "@/modules/auth/components/auth-heading";
import { VerifyEmailPanel } from "@/modules/auth/components/verify-email-panel";
import { getT } from "@/server/i18n";
import { Alert } from "@/shared/ui/alert";
import { verifyEmailAction } from "../actions";

export const metadata: Metadata = { title: "Verify email", referrer: "no-referrer" };

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const [{ token }, { t }] = await Promise.all([searchParams, getT()]);
  return (
    <>
      <AuthHeading title={t("auth.verifyTitle")} />
      {typeof token === "string" && token.length >= 20 ? (
        <VerifyEmailPanel token={token} action={verifyEmailAction} />
      ) : (
        <Alert tone="danger">{t("auth.missingToken")}</Alert>
      )}
    </>
  );
}
