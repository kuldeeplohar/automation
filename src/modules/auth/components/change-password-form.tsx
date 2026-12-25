"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { useT } from "@/shared/i18n/i18n-provider";
import type { ActionResult, ErrorBody } from "@/shared/result";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { describedBy, Field } from "@/shared/ui/field";
import { applyFieldErrors } from "@/shared/ui/form-helpers";
import { PasswordInput } from "@/shared/ui/password-input";
import { changePasswordSchema, type ChangePasswordInput } from "../schemas/auth.schemas";

const FIELDS = ["currentPassword", "newPassword", "confirmPassword"] as const;

export function ChangePasswordForm({ action }: { action: (input: ChangePasswordInput) => Promise<ActionResult<undefined>> }) {
  const t = useT();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const [done, setDone] = useState(false);
  const form = useForm<z.input<typeof changePasswordSchema>>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => {
    setError(null);
    setDone(false);
    startTransition(async () => {
      const res = await action(values);
      if (res.ok) {
        setDone(true);
        form.reset();
      } else if (res.error.code === "INVALID_CREDENTIALS") {
        form.setError("currentPassword", { type: "server", message: res.error.message });
      } else if (!applyFieldErrors(form.setError, res.error.fieldErrors, FIELDS)) setError(res.error);
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {done ? <Alert tone="success">{t("settings.passwordChanged")}</Alert> : null}
      <ErrorNotice error={error} />
      <Field id="currentPassword" label={t("settings.currentPassword")} error={errors.currentPassword?.message}>
        <PasswordInput
          id="currentPassword"
          autoComplete="current-password"
          aria-invalid={!!errors.currentPassword}
          aria-describedby={describedBy("currentPassword", { error: errors.currentPassword?.message })}
          {...form.register("currentPassword")}
        />
      </Field>
      <Field id="newPassword" label={t("auth.newPassword")} error={errors.newPassword?.message} hint={t("auth.passwordHint")}>
        <PasswordInput
          id="newPassword"
          autoComplete="new-password"
          aria-invalid={!!errors.newPassword}
          aria-describedby={describedBy("newPassword", { error: errors.newPassword?.message, hint: true })}
          {...form.register("newPassword")}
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
      <Button type="submit" loading={pending}>
        {t("settings.changePassword")}
      </Button>
    </form>
  );
}
