"use client";

import { FileText, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { useT } from "@/shared/i18n/i18n-provider";
import type { ActionResult, ErrorBody } from "@/shared/result";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button, buttonVariants } from "@/shared/ui/button";
import { cn } from "@/shared/ui/cn";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { Field } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import { STARTER_TEMPLATES } from "../domain/template";
import { parseTemplate, renderTemplate } from "../domain/template-syntax";

export interface TemplateView {
  id: string;
  name: string;
  body: string;
  defaults: Record<string, string>;
}

export function TemplateEditor({
  templates,
  save,
  remove,
}: {
  templates: TemplateView[];
  save: (input: { templateId: string | null; name: string; body: string; defaults: Record<string, string> }) => Promise<ActionResult<{ id: string }>>;
  remove: (id: string) => Promise<ActionResult<undefined>>;
}) {
  const t = useT();
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(templates[0]?.id ?? null);
  const current = templates.find((x) => x.id === selected) ?? null;
  const [name, setName] = useState(current?.name ?? "");
  const [body, setBody] = useState(current?.body ?? "");
  const [values, setValues] = useState<Record<string, string>>(current?.defaults ?? {});
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);

  const parsed = useMemo(() => parseTemplate(body), [body]);
  const preview = useMemo(() => (parsed.errors.length ? null : renderTemplate(body, values)), [body, values, parsed.errors.length]);

  const open = (tpl: TemplateView | null, starter?: { name: string; body: string }) => {
    setSelected(tpl?.id ?? null);
    setName(tpl?.name ?? starter?.name ?? "");
    setBody(tpl?.body ?? starter?.body ?? "");
    setValues(tpl?.defaults ?? {});
    setError(null);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
      <aside className="space-y-3">
        <Button variant="secondary" block onClick={() => open(null)}>
          <Plus aria-hidden /> {t("templates.new")}
        </Button>
        {templates.length ? (
          <ul className="space-y-1">
            {templates.map((tpl) => (
              <li key={tpl.id}>
                <button
                  type="button"
                  onClick={() => open(tpl)}
                  aria-current={tpl.id === selected ? "true" : undefined}
                  className={cn("flex min-h-11 w-full items-center gap-2 rounded-md px-3 text-left text-sm", tpl.id === selected ? "bg-accent-soft font-medium text-accent-soft-foreground" : "hover:bg-surface-muted")}
                >
                  <FileText className="size-4 shrink-0" aria-hidden />
                  <span className="truncate">{tpl.name}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t("templates.empty")}</p>
        )}
        <div className="space-y-1 border-t border-border pt-3">
          <p className="text-xs font-medium text-muted-foreground">{t("templates.starters")}</p>
          {STARTER_TEMPLATES.map((s) => (
            <button key={s.name} type="button" className="block min-h-11 w-full rounded-md px-3 text-left text-sm hover:bg-surface-muted" onClick={() => open(null, s)}>
              {s.name}
            </button>
          ))}
        </div>
      </aside>

      <div className="min-w-0 space-y-5">
        <ErrorNotice error={error && !error.fieldErrors ? error : null} />
        <Field id="tpl-name" label={t("templates.name")} error={error?.fieldErrors?.name?.[0]}>
          <Input id="tpl-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="space-y-1.5">
          <label htmlFor="tpl-body" className="text-sm font-medium">
            {t("templates.body")}
          </label>
          <textarea
            id="tpl-body"
            rows={8}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            spellCheck={false}
            aria-invalid={parsed.errors.length > 0}
            aria-describedby={parsed.errors.length ? "tpl-errors" : undefined}
            className="block w-full rounded-md border border-input bg-surface p-3 font-mono text-sm"
          />
        </div>
        {parsed.errors.length || error?.fieldErrors?.body ? (
          <Alert tone="danger" title={t("templates.errors")}>
            <ul id="tpl-errors" className="list-disc space-y-1 pl-4">
              {(parsed.errors.length ? parsed.errors.map((e) => `Line ${e.line}, column ${e.column}: ${e.message}`) : error!.fieldErrors!.body!).map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </Alert>
        ) : null}

        <section aria-labelledby="vars" className="space-y-3">
          <h2 id="vars" className="text-sm font-medium">
            {t("templates.variables")}
          </h2>
          {parsed.variables.length === 0 ? <p className="text-sm text-muted-foreground">{t("templates.none")}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            {parsed.variables.map((v) => (
              <Field
                key={v.name}
                id={`var-${v.name}`}
                label={
                  <span className="flex items-center gap-2">
                    <span className="font-mono">{v.name}</span>
                    <Badge tone={v.required ? "accent" : "neutral"}>{v.required ? t("templates.required") : t("templates.optional")}</Badge>
                  </span>
                }
                hint={v.defaultValue ? `${t("templates.default")}: ${v.defaultValue}` : undefined}
              >
                <Input id={`var-${v.name}`} value={values[v.name] ?? ""} placeholder={v.defaultValue ?? ""} onChange={(e) => setValues({ ...values, [v.name]: e.target.value })} />
              </Field>
            ))}
          </div>
        </section>

        <section aria-labelledby="preview" className="space-y-2">
          <h2 id="preview" className="text-sm font-medium">
            {t("templates.preview")}
          </h2>
          <div className="rounded-md border border-border bg-surface-muted p-3 text-sm whitespace-pre-wrap">
            {preview && !preview.missing.length ? preview.text : <span className="text-muted-foreground">{t("templates.fill")}{preview?.missing.length ? `: ${preview.missing.join(", ")}` : ""}</span>}
          </div>
        </section>

        <div className="flex flex-wrap gap-2">
          <Button
            loading={pending}
            disabled={parsed.errors.length > 0 || !name.trim() || !body.trim()}
            onClick={() =>
              startTransition(async () => {
                setError(null);
                const res = await save({ templateId: selected, name, body, defaults: values });
                if (res.ok) {
                  setSelected(res.data.id);
                  router.refresh();
                } else setError(res.error);
              })
            }
          >
            {t("templates.save")}
          </Button>
          {selected ? (
            <Link href={`/app/studio?template=${selected}`} className={buttonVariants({ variant: "secondary" })}>
              {t("templates.use")}
            </Link>
          ) : null}
          {selected ? (
            <Button
              variant="ghost"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const res = await remove(selected);
                  if (res.ok) {
                    open(null);
                    router.refresh();
                  } else setError(res.error);
                })
              }
            >
              <Trash2 aria-hidden /> {t("templates.delete")}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
