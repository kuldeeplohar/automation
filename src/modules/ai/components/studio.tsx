"use client";

import { ImageIcon, RefreshCw, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import type { MediaItemView } from "@/modules/media/components/types";
import { captionStats, MEDIA_RULES, type PostFormat } from "@/modules/media/domain/media-rules";
import { parseTemplate } from "@/modules/templates/domain/template-syntax";
import { useT } from "@/shared/i18n/i18n-provider";
import type { MessageKey } from "@/shared/i18n/messages";
import type { ErrorBody } from "@/shared/result";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { cn } from "@/shared/ui/cn";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { Field } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import type { ContentPart, Variant } from "../domain/generation";
import type { StudioActions } from "./types";

interface Account {
  id: string;
  platform: "FACEBOOK" | "INSTAGRAM";
  label: string;
  publishable: boolean;
}

const FORMATS: PostFormat[] = ["IG_IMAGE", "IG_CAROUSEL", "IG_REEL", "IG_STORY", "FB_POST", "FB_REEL"];
const PARTS: Array<{ part: ContentPart; key: MessageKey; multiline?: boolean }> = [
  { part: "hook", key: "studio.hook" },
  { part: "caption", key: "studio.caption", multiline: true },
  { part: "callToAction", key: "studio.callToAction" },
  { part: "hashtags", key: "studio.hashtags" },
  { part: "altText", key: "studio.altText", multiline: true },
  { part: "imagePrompt", key: "studio.imagePrompt", multiline: true },
];
const area = "block w-full rounded-md border border-input bg-surface p-3 text-base sm:text-sm";
const select = "block min-h-11 w-full rounded-md border border-input bg-surface px-3 text-base sm:text-sm";

export function Studio({
  templates,
  initialTemplateId,
  accounts,
  configured,
  actions,
}: {
  templates: Array<{ id: string; name: string; body: string; defaults: Record<string, string> }>;
  initialTemplateId: string | null;
  accounts: Account[];
  configured: boolean;
  actions: StudioActions;
}) {
  const t = useT();
  const router = useRouter();
  const [source, setSource] = useState<"template" | "topic">(initialTemplateId ? "template" : "topic");
  const [templateId, setTemplateId] = useState(initialTemplateId ?? templates[0]?.id ?? "");
  const template = templates.find((x) => x.id === templateId) ?? null;
  const vars = useMemo(() => (template ? parseTemplate(template.body).variables : []), [template]);
  const [values, setValues] = useState<Record<string, string>>(template?.defaults ?? {});
  const [topic, setTopic] = useState("");
  const [platforms, setPlatforms] = useState<Array<"FACEBOOK" | "INSTAGRAM">>(["INSTAGRAM", "FACEBOOK"]);
  const [format, setFormat] = useState<PostFormat>("IG_IMAGE");
  const [count, setCount] = useState(2);
  const [language, setLanguage] = useState("");
  const [tone, setTone] = useState("");
  const [result, setResult] = useState<{ generationId: string; variants: Variant[]; warnings: string[] } | null>(null);
  const [chosen, setChosen] = useState(0);
  const [image, setImage] = useState<MediaItemView | null>(null);
  const [overlayText, setOverlayText] = useState("");
  const [addLogo, setAddLogo] = useState(true);
  const [shape, setShape] = useState<"square" | "portrait" | "landscape">("square");
  const [targets, setTargets] = useState<string[]>(accounts.filter((a) => a.publishable).map((a) => a.id));
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<ErrorBody["error"] | null>(null);

  if (!configured) return <Alert tone="info">{t("studio.notConfigured")}</Alert>;

  const run = (label: string, fn: () => Promise<void>) => {
    setError(null);
    setBusy(label);
    startTransition(async () => {
      await fn();
      setBusy(null);
    });
  };

  const variant = result?.variants[chosen] ?? null;
  const updateVariant = (patch: Partial<Variant>) =>
    setResult((r) => (r ? { ...r, variants: r.variants.map((v, i) => (i === chosen ? { ...v, ...patch } : v)) } : r));

  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <section aria-label={t("studio.source")} className="space-y-4">
        <ErrorNotice error={error && !error.fieldErrors ? error : null} />
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t("studio.source")}</legend>
          <div className="flex gap-2">
            {(["topic", "template"] as const).map((s) => (
              <Button key={s} size="sm" variant={source === s ? "primary" : "secondary"} aria-pressed={source === s} onClick={() => setSource(s)} disabled={s === "template" && !templates.length}>
                {s === "topic" ? t("studio.topic") : t("studio.template")}
              </Button>
            ))}
          </div>
        </fieldset>

        {source === "topic" ? (
          <Field id="topic" label={t("studio.topic")} error={error?.fieldErrors?.topic?.[0]}>
            <textarea id="topic" rows={3} className={area} placeholder={t("studio.topicPlaceholder")} value={topic} onChange={(e) => setTopic(e.target.value)} />
          </Field>
        ) : (
          <div className="space-y-3">
            <Field id="template" label={t("studio.template")}>
              <select
                id="template"
                className={select}
                value={templateId}
                onChange={(e) => {
                  setTemplateId(e.target.value);
                  setValues(templates.find((x) => x.id === e.target.value)?.defaults ?? {});
                }}
              >
                {templates.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </Field>
            {vars.map((v) => (
              <Field key={v.name} id={`v-${v.name}`} label={`${v.name}${v.required ? " *" : ""}`} error={error?.fieldErrors?.[`variables.${v.name}`]?.[0]}>
                <Input id={`v-${v.name}`} placeholder={v.defaultValue ?? ""} value={values[v.name] ?? ""} onChange={(e) => setValues({ ...values, [v.name]: e.target.value })} />
              </Field>
            ))}
          </div>
        )}

        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t("studio.platforms")}</legend>
          <div className="flex gap-4">
            {(["INSTAGRAM", "FACEBOOK"] as const).map((p) => (
              <label key={p} className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={platforms.includes(p)} onChange={() => setPlatforms((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]))} />
                {p === "INSTAGRAM" ? "Instagram" : "Facebook"}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <Field id="format" label={t("studio.format")}>
            <select id="format" className={select} value={format} onChange={(e) => setFormat(e.target.value as PostFormat)}>
              {FORMATS.map((f) => (
                <option key={f} value={f}>
                  {t(`composer.fmt_${f}` as MessageKey)}
                </option>
              ))}
            </select>
          </Field>
          <Field id="count" label={t("studio.variants")}>
            <select id="count" className={select} value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {[1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </Field>
          <Field id="language" label={t("studio.language")}>
            <select id="language" className={select} value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="">—</option>
              <option value="hinglish">Hinglish</option>
              <option value="hindi">हिन्दी</option>
              <option value="english">English</option>
            </select>
          </Field>
          <Field id="tone" label={t("studio.tone")}>
            <Input id="tone" value={tone} onChange={(e) => setTone(e.target.value)} />
          </Field>
        </div>
        <Button
          block
          loading={busy === "generate"}
          disabled={pending || !platforms.length}
          onClick={() =>
            run("generate", async () => {
              const res = await actions.generate({ templateId: source === "template" ? templateId : null, topic: source === "topic" ? topic : null, variables: values, platforms, format, variants: count, language: language || null, tone: tone || null });
              if (res.ok) {
                setResult(res.data);
                setChosen(0);
                setImage(null);
              } else setError(res.error);
            })
          }
        >
          <Sparkles aria-hidden /> {busy === "generate" ? t("studio.generating") : t("studio.generate")}
        </Button>
        <Link href="/app/studio/autopilot" className="block text-sm text-accent underline-offset-4 hover:underline">
          {t("studio.autopilot")} →
        </Link>
      </section>

      <section aria-label={t("studio.results")} className="min-w-0 space-y-4">
        {result ? (
          <>
            {result.warnings.length ? (
              <Alert tone="warning" title={t("studio.warnings")}>
                <ul className="list-disc pl-4">
                  {result.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </Alert>
            ) : null}
            <div className="flex gap-2" role="tablist">
              {result.variants.map((_, i) => (
                <Button key={i} size="sm" role="tab" aria-selected={i === chosen} variant={i === chosen ? "primary" : "secondary"} onClick={() => setChosen(i)}>
                  {t("studio.variant", { n: i + 1 })}
                </Button>
              ))}
            </div>
            {variant ? (
              <div className="space-y-4 rounded-md border border-border bg-surface p-4">
                {PARTS.map(({ part, key, multiline }) => (
                  <div key={part} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor={`p-${part}`} className="text-sm font-medium">
                        {t(key)}
                      </label>
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={busy === part}
                        disabled={pending}
                        onClick={() =>
                          run(part, async () => {
                            const res = await actions.regeneratePart({ generationId: result.generationId, variantIndex: chosen, part, instruction: null });
                            if (res.ok) updateVariant(res.data.variant);
                            else setError(res.error);
                          })
                        }
                      >
                        <RefreshCw aria-hidden /> {t("studio.regenerate")}
                      </Button>
                    </div>
                    {part === "hashtags" ? (
                      <Input id={`p-${part}`} value={variant.hashtags.map((h) => `#${h}`).join(" ")} onChange={(e) => updateVariant({ hashtags: e.target.value.split(/\s+/).map((x) => x.replace(/^#+/, "")).filter(Boolean) })} />
                    ) : multiline ? (
                      <textarea id={`p-${part}`} rows={3} className={area} value={variant[part]} onChange={(e) => updateVariant({ [part]: e.target.value } as Partial<Variant>)} />
                    ) : (
                      <Input id={`p-${part}`} value={variant[part]} onChange={(e) => updateVariant({ [part]: e.target.value } as Partial<Variant>)} />
                    )}
                  </div>
                ))}
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between">
                      <label htmlFor="ig" className="text-sm font-medium">
                        {t("studio.igCaption")}
                      </label>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {captionStats(variant.instagramCaption).chars} / {MEDIA_RULES.instagram.caption.maxChars} · {captionStats(variant.instagramCaption).hashtags} / {MEDIA_RULES.instagram.caption.maxHashtags} #
                      </span>
                    </div>
                    <textarea id="ig" rows={8} className={area} value={variant.instagramCaption} onChange={(e) => updateVariant({ instagramCaption: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="fb" className="text-sm font-medium">
                      {t("studio.fbCaption")}
                    </label>
                    <textarea id="fb" rows={8} className={area} value={variant.facebookCaption} onChange={(e) => updateVariant({ facebookCaption: e.target.value })} />
                  </div>
                </div>
              </div>
            ) : null}

            {variant ? (
              <div className="space-y-3 rounded-md border border-border bg-surface p-4">
                <h2 className="text-sm font-medium">{t("studio.image")}</h2>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field id="overlay" label={t("studio.overlayText")} className="sm:col-span-2">
                    <Input id="overlay" value={overlayText} maxLength={120} onChange={(e) => setOverlayText(e.target.value)} />
                  </Field>
                  <Field id="shape" label={t("studio.shape")}>
                    <select id="shape" className={select} value={shape} onChange={(e) => setShape(e.target.value as typeof shape)}>
                      <option value="square">{t("studio.square")}</option>
                      <option value="portrait">{t("studio.portrait")}</option>
                      <option value="landscape">{t("studio.landscape")}</option>
                    </select>
                  </Field>
                </div>
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={addLogo} onChange={(e) => setAddLogo(e.target.checked)} />
                  {t("studio.addLogo")}
                </label>
                <Button
                  variant="secondary"
                  loading={busy === "image"}
                  disabled={pending}
                  onClick={() =>
                    run("image", async () => {
                      const res = await actions.generateImage({ prompt: variant.imagePrompt, overlayText: overlayText || null, addLogo, shape });
                      if (res.ok) setImage(res.data);
                      else setError(res.error);
                    })
                  }
                >
                  <ImageIcon aria-hidden /> {t("studio.createImage")}
                </Button>
                {image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={image.previewUrl} alt={variant.altText} className="max-h-96 rounded-md border border-border" />
                ) : null}
              </div>
            ) : null}

            {variant ? (
              <div className="space-y-3 rounded-md border border-border bg-surface p-4">
                <h2 className="text-sm font-medium">{t("studio.chooseAccounts")}</h2>
                <div className="flex flex-wrap gap-3">
                  {accounts.map((a) => (
                    <label key={a.id} className={cn("flex min-h-11 items-center gap-2 text-sm", !a.publishable && "opacity-60")}>
                      <input type="checkbox" className="size-5 accent-[var(--accent)]" disabled={!a.publishable} checked={targets.includes(a.id)} onChange={() => setTargets((cur) => (cur.includes(a.id) ? cur.filter((x) => x !== a.id) : [...cur, a.id]))} />
                      {a.label}
                      {!a.publishable ? <Badge tone="warning">{t("composer.locked")}</Badge> : null}
                    </label>
                  ))}
                </div>
                <Button
                  loading={busy === "use"}
                  disabled={pending || !targets.length}
                  onClick={() =>
                    run("use", async () => {
                      const chosenAccounts = accounts.filter((a) => targets.includes(a.id));
                      const res = await actions.useVariant({
                        content: variant.facebookCaption,
                        igCaption: variant.instagramCaption,
                        altText: variant.altText,
                        mediaIds: image ? [image.id] : [],
                        targets: chosenAccounts.map((a) => ({ socialAccountId: a.id, format: a.platform === "INSTAGRAM" ? (format.startsWith("IG_") ? format : "IG_IMAGE") : format.startsWith("FB_") ? format : "FB_POST" })),
                      });
                      if (res.ok) router.push(`/app/compose?post=${res.data.postId}`);
                      else setError(res.error);
                    })
                  }
                >
                  {t("studio.openComposer")}
                </Button>
              </div>
            ) : null}
          </>
        ) : (
          <div className="flex min-h-64 flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border p-8 text-center">
            <Sparkles className="size-8 text-muted-foreground" aria-hidden />
            <p className="text-sm text-muted-foreground">{t("studio.subtitle")}</p>
          </div>
        )}
      </section>
    </div>
  );
}
