"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { applyFieldErrors } from "@/shared/ui/form-helpers";
import { PasswordInput } from "@/shared/ui/password-input";
import { useT } from "@/shared/i18n/i18n-provider";
import type { ActionResult, ErrorBody } from "@/shared/result";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { describedBy, Field } from "@/shared/ui/field";
import { resetPasswordSchema, type ResetPasswordInput } from "../schemas/auth.schemas";

export function ResetPasswordForm({ token, action }: { token: string; action: (input: ResetPasswordInput) => Promise<ActionResult<undefined>> }) {
  const t = useT();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const [done, setDone] = useState(false);
  const form = useForm<z.input<typeof resetPasswordSchema>>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { token, password: "", confirmPassword: "" },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => {
    setError(null);
    startTransition(async () => {
      const res = await action(values);
      if (res.ok) setDone(true);
      else if (!applyFieldErrors(form.setError, res.error.fieldErrors, ["password", "confirmPassword"])) setError(res.error);
    });
  });

  if (done) {
    return (
      <div className="space-y-4">
        <Alert tone="success">{t("auth.resetDone")}</Alert>
        <Button asChild block>
          <Link href="/login">{t("common.signIn")}</Link>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <ErrorNotice error={error} />
      {error?.code === "TOKEN_INVALID" ? (
        <Link href="/forgot-password" className="block text-sm text-accent underline underline-offset-4">
          {t("auth.sendResetLink")}
        </Link>
      ) : null}
      <input type="hidden" {...form.register("token")} />
      <Field id="password" label={t("auth.newPassword")} error={errors.password?.message} hint={t("auth.passwordHint")}>
        <PasswordInput
          id="password"
          autoComplete="new-password"
          aria-invalid={!!errors.password}
          aria-describedby={describedBy("password", { error: errors.password?.message, hint: true })}
          {...form.register("password")}
        />
      </Field>
      <Field id="confirmPassword" label={t("auth.confirmPassword")} error={errors.confirmPassword?.message}>
        <PasswordInput
          id="confirmPassword"
          autoComplete="new-password"
          aria-invalid={!!errors.confirmPassword}
          aria-describedby={describedBy("confirmPassword", { error: errors.confirmPassword?.message })}
          {...form.register("confirmPassword")}
        />
      </Field>
      <Button type="submit" block loading={pending}>
        {t("auth.setPassword")}
      </Button>
    </form>
  );
}
