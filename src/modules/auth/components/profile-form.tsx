"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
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
import { Input } from "@/shared/ui/input";
import { profileSchema, type ProfileInput } from "../schemas/auth.schemas";

export function ProfileForm({
  defaultValues,
  email,
  action,
}: {
  defaultValues: ProfileInput;
  email: string;
  action: (input: ProfileInput) => Promise<ActionResult<undefined>>;
}) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const [saved, setSaved] = useState(false);
  const form = useForm<z.input<typeof profileSchema>>({ resolver: zodResolver(profileSchema), defaultValues });
  const { errors, isDirty } = form.formState;

  const onSubmit = form.handleSubmit((values) => {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const res = await action(values);
      if (res.ok) {
        setSaved(true);
        form.reset(values);
        router.refresh();
      } else if (!applyFieldErrors(form.setError, res.error.fieldErrors, ["name", "locale"])) setError(res.error);
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {saved ? <Alert tone="success">{t("settings.profileSaved")}</Alert> : null}
      <ErrorNotice error={error} />
      <Field id="profile-email" label={t("common.email")}>
        <Input id="profile-email" value={email} readOnly disabled />
      </Field>
      <Field id="profile-name" label={t("common.name")} error={errors.name?.message}>
        <Input
          id="profile-name"
          autoComplete="name"
          aria-invalid={!!errors.name}
          aria-describedby={describedBy("profile-name", { error: errors.name?.message })}
          {...form.register("name")}
        />
      </Field>
      <Field id="profile-locale" label={t("common.language")} error={errors.locale?.message}>
        <select
          id="profile-locale"
          className="block min-h-11 w-full rounded-md border border-input bg-surface px-3 text-base sm:text-sm"
          {...form.register("locale")}
        >
          <option value="en">English</option>
          <option value="hinglish">Hinglish</option>
        </select>
      </Field>
      <Button type="submit" loading={pending} disabled={!isDirty}>
        {pending ? t("common.saving") : t("common.save")}
      </Button>
    </form>
  );
}
