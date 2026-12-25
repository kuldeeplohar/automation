"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { applyFieldErrors } from "@/shared/ui/form-helpers";
import { useT } from "@/shared/i18n/i18n-provider";
import type { ActionResult, ErrorBody } from "@/shared/result";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { describedBy, Field } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import { emailOnlySchema, type EmailOnlyInput } from "../schemas/auth.schemas";

export function ForgotPasswordForm({ action }: { action: (input: EmailOnlyInput) => Promise<ActionResult<{ status: "CHECK_EMAIL" }>> }) {
  const t = useT();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const [sent, setSent] = useState(false);
  const form = useForm<z.input<typeof emailOnlySchema>>({ resolver: zodResolver(emailOnlySchema), defaultValues: { email: "" } });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => {
    setError(null);
    startTransition(async () => {
      const res = await action(values);
      if (res.ok) setSent(true);
      else if (!applyFieldErrors(form.setError, res.error.fieldErrors, ["email"])) setError(res.error);
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {sent ? <Alert tone="success">{t("auth.forgotSent")}</Alert> : null}
      <ErrorNotice error={error} />
      <Field id="email" label={t("common.email")} error={errors.email?.message}>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          aria-invalid={!!errors.email}
          aria-describedby={describedBy("email", { error: errors.email?.message })}
          {...form.register("email")}
        />
      </Field>
      <Button type="submit" block loading={pending}>
        {t("auth.sendResetLink")}
      </Button>
      <p className="text-center text-sm">
        <Link href="/login" className="text-accent underline-offset-4 hover:underline">
          {t("common.back")}
        </Link>
      </p>
    </form>
  );
}
