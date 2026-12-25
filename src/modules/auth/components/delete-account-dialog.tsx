"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { useT } from "@/shared/i18n/i18n-provider";
import type { ActionResult, ErrorBody } from "@/shared/result";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/shared/ui/dialog";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { describedBy, Field } from "@/shared/ui/field";
import { applyFieldErrors } from "@/shared/ui/form-helpers";
import { Input } from "@/shared/ui/input";
import { PasswordInput } from "@/shared/ui/password-input";
import { deleteAccountSchema, type DeleteAccountInput } from "../schemas/auth.schemas";

export function DeleteAccountDialog({ action }: { action: (input: DeleteAccountInput) => Promise<ActionResult<undefined>> }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const form = useForm<z.input<typeof deleteAccountSchema>>({
    resolver: zodResolver(deleteAccountSchema),
    defaultValues: { password: "", confirm: "" as "DELETE" },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => {
    setError(null);
    startTransition(async () => {
      const res = await action(values);
      // On success the action redirects away.
      if (res && !res.ok) {
        if (res.error.code === "INVALID_CREDENTIALS") form.setError("password", { type: "server", message: res.error.message });
        else if (!applyFieldErrors(form.setError, res.error.fieldErrors, ["password", "confirm"])) setError(res.error);
      }
    });
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          form.reset();
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="danger">{t("settings.deleteAccount")}</Button>
      </DialogTrigger>
      <DialogContent title={t("settings.deleteConfirmTitle")} description={t("settings.deleteConfirmBody")}>
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <ErrorNotice error={error} />
          <Field id="delete-confirm" label={t("settings.typeDelete")} error={errors.confirm?.message}>
            <Input
              id="delete-confirm"
              autoComplete="off"
              autoCapitalize="characters"
              aria-invalid={!!errors.confirm}
              aria-describedby={describedBy("delete-confirm", { error: errors.confirm?.message })}
              {...form.register("confirm")}
            />
          </Field>
          <Field id="delete-password" label={t("common.password")} error={errors.password?.message}>
            <PasswordInput
              id="delete-password"
              autoComplete="current-password"
              aria-invalid={!!errors.password}
              aria-describedby={describedBy("delete-password", { error: errors.password?.message })}
              {...form.register("password")}
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" variant="danger" loading={pending}>
              {pending ? t("settings.deleting") : t("settings.deleteAccount")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
