"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { PasswordInput } from "@/shared/ui/password-input";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { applyFieldErrors } from "@/shared/ui/form-helpers";
import { useT } from "@/shared/i18n/i18n-provider";
import type { ActionResult, ErrorBody } from "@/shared/result";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { describedBy, Field } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import { loginSchema, type EmailOnlyInput, type LoginInput } from "../schemas/auth.schemas";

type LoginValues = z.input<typeof loginSchema>;

export function LoginForm({
  next,
  notice,
  loginAction,
  resendAction,
}: {
  next?: string;
  notice?: string;
  loginAction: (input: LoginInput & { next?: string }) => Promise<ActionResult<{ redirectTo: string }>>;
  resendAction: (input: EmailOnlyInput) => Promise<ActionResult<{ status: "CHECK_EMAIL" }>>;
}) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const [resent, setResent] = useState(false);
  const form = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: "", password: "" } });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => {
    setError(null);
    setResent(false);
    startTransition(async () => {
      const res = await loginAction({ ...values, next });
      if (res.ok) {
        router.replace(res.data.redirectTo);
        router.refresh();
        return;
      }
      if (!applyFieldErrors(form.setError, res.error.fieldErrors, ["email", "password"])) setError(res.error);
    });
  });

  const resend = () =>
    startTransition(async () => {
      const res = await resendAction({ email: form.getValues("email") });
      if (res.ok) {
        setError(null);
        setResent(true);
      } else setError(res.error);
    });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      {resent ? <Alert tone="success" title={t("auth.checkEmailTitle")}>{t("auth.checkEmailBody")}</Alert> : null}
      {error?.code === "EMAIL_NOT_VERIFIED" ? (
        <Alert tone="warning">
          <p>{t("auth.notVerifiedBody")}</p>
          <Button variant="link" onClick={resend} disabled={pending} className="mt-1">
            {t("auth.resendLink")}
          </Button>
        </Alert>
      ) : (
        <ErrorNotice error={error} />
      )}

      <Field id="email" label={t("common.email")} error={errors.email?.message}>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={!!errors.email}
          aria-describedby={describedBy("email", { error: errors.email?.message })}
          {...form.register("email")}
        />
      </Field>
      <Field id="password" label={t("common.password")} error={errors.password?.message}>
        <PasswordInput
          id="password"
          autoComplete="current-password"
          aria-invalid={!!errors.password}
          aria-describedby={describedBy("password", { error: errors.password?.message })}
          {...form.register("password")}
        />
      </Field>
      <div className="flex justify-end">
        <Link href="/forgot-password" className="text-sm text-accent underline-offset-4 hover:underline">
          {t("auth.forgotLink")}
        </Link>
      </div>
      <Button type="submit" block loading={pending}>
        {t("common.signIn")}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        {t("auth.noAccount")}{" "}
        <Link href="/signup" className="font-medium text-accent underline-offset-4 hover:underline">
          {t("common.signUp")}
        </Link>
      </p>
    </form>
  );
}
