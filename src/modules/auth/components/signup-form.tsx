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
import { Input } from "@/shared/ui/input";
import { signUpSchema, type SignUpInput } from "../schemas/auth.schemas";

type SignUpValues = z.input<typeof signUpSchema>;
const FIELDS = ["name", "email", "password", "acceptTerms"] as const;

export function SignUpForm({ signUpAction }: { signUpAction: (input: SignUpInput) => Promise<ActionResult<{ status: "CHECK_EMAIL" }>> }) {
  const t = useT();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const [done, setDone] = useState(false);
  const form = useForm<SignUpValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { name: "", email: "", password: "", acceptTerms: false as unknown as true },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => {
    setError(null);
    startTransition(async () => {
      const res = await signUpAction(values);
      if (res.ok) setDone(true);
      else if (!applyFieldErrors(form.setError, res.error.fieldErrors, FIELDS)) setError(res.error);
    });
  });

  if (done) {
    return (
      <div className="space-y-4">
        <Alert tone="success" title={t("auth.checkEmailTitle")}>
          {t("auth.checkEmailBody")}
        </Alert>
        <Button asChild variant="secondary" block>
          <Link href="/login">{t("common.signIn")}</Link>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <ErrorNotice error={error} />
      <Field id="name" label={t("common.name")} error={errors.name?.message}>
        <Input id="name" autoComplete="name" aria-invalid={!!errors.name} aria-describedby={describedBy("name", { error: errors.name?.message })} {...form.register("name")} />
      </Field>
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
      <Field id="password" label={t("common.password")} error={errors.password?.message} hint={t("auth.passwordHint")}>
        <PasswordInput
          id="password"
          autoComplete="new-password"
          aria-invalid={!!errors.password}
          aria-describedby={describedBy("password", { error: errors.password?.message, hint: true })}
          {...form.register("password")}
        />
      </Field>
      <div className="space-y-1.5">
        <label className="flex min-h-11 items-start gap-3 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-5 shrink-0 accent-[var(--accent)]"
            aria-invalid={!!errors.acceptTerms}
            aria-describedby={errors.acceptTerms ? "acceptTerms-error" : undefined}
            {...form.register("acceptTerms")}
          />
          <span>
            {t("auth.acceptTermsPrefix")}{" "}
            <Link href="/terms" target="_blank" className="text-accent underline underline-offset-4">
              {t("auth.terms")}
            </Link>{" "}
            {t("auth.and")}{" "}
            <Link href="/privacy" target="_blank" className="text-accent underline underline-offset-4">
              {t("auth.privacy")}
            </Link>
          </span>
        </label>
        {errors.acceptTerms ? (
          <p id="acceptTerms-error" role="alert" className="text-sm text-danger">
            {errors.acceptTerms.message}
          </p>
        ) : null}
      </div>
      <Button type="submit" block loading={pending}>
        {t("common.signUp")}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        {t("auth.haveAccount")}{" "}
        <Link href="/login" className="font-medium text-accent underline-offset-4 hover:underline">
          {t("common.signIn")}
        </Link>
      </p>
    </form>
  );
}
