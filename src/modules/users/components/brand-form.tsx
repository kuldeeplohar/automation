"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { MediaLibrary } from "@/modules/media/components/media-library";
import type { MediaActions, MediaItemView } from "@/modules/media/components/types";
import { useT } from "@/shared/i18n/i18n-provider";
import type { ActionResult, ErrorBody } from "@/shared/result";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent } from "@/shared/ui/dialog";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { Field } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import { Section } from "@/shared/ui/section";
import type { BrandProfileInput } from "../schemas/brand.schemas";

interface BrandValues {
  businessName: string;
  industry: string;
  products: string;
  audience: string;
  tone: string;
  language: "hindi" | "hinglish" | "english";
  colours: string[];
  logoMediaId: string | null;
  bannedWords: string[];
  requiredDisclaimers: string[];
}

interface Props {
  brand: BrandValues;
  logoUrl: string | null;
  workspace: { name: string; timezone: string };
  timezones: string[];
  library: { items: MediaItemView[]; nextCursor: string | null };
  mediaActions: MediaActions;
  saveBrand: (input: BrandProfileInput) => Promise<ActionResult<undefined>>;
  saveWorkspace: (input: { name: string; timezone: string }) => Promise<ActionResult<undefined>>;
}

const textarea = "block w-full rounded-md border border-input bg-surface p-3 text-base sm:text-sm";
const select = "block min-h-11 w-full rounded-md border border-input bg-surface px-3 text-base sm:text-sm";

export function BrandForm({ brand, logoUrl, workspace, timezones, library, mediaActions, saveBrand, saveWorkspace }: Props) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const [saved, setSaved] = useState<"brand" | "workspace" | null>(null);
  const [b, setB] = useState({
    ...brand,
    coloursText: brand.colours.join(", "),
    bannedText: brand.bannedWords.join(", "),
    disclaimersText: brand.requiredDisclaimers.join("\n"),
  });
  const [logo, setLogo] = useState<{ id: string | null; url: string | null }>({ id: brand.logoMediaId, url: logoUrl });
  const [pickLogo, setPickLogo] = useState(false);
  const [ws, setWs] = useState(workspace);
  const fe = error?.fieldErrors ?? {};
  const split = (s: string, sep: RegExp) => s.split(sep).map((x) => x.trim()).filter(Boolean);

  const submitBrand = () =>
    startTransition(async () => {
      setError(null);
      setSaved(null);
      const res = await saveBrand({
        businessName: b.businessName,
        industry: b.industry,
        products: b.products,
        audience: b.audience,
        tone: b.tone,
        language: b.language,
        colours: split(b.coloursText, /[,\s]+/),
        logoMediaId: logo.id,
        bannedWords: split(b.bannedText, /,/),
        requiredDisclaimers: split(b.disclaimersText, /\n/),
      });
      if (res.ok) {
        setSaved("brand");
        router.refresh();
      } else setError(res.error);
    });

  const text = (key: "businessName" | "industry" | "audience" | "tone", label: string) => (
    <Field id={key} label={label} error={fe[key]?.[0]}>
      <Input id={key} value={b[key]} onChange={(e) => setB({ ...b, [key]: e.target.value })} />
    </Field>
  );

  return (
    <div className="max-w-2xl">
      <ErrorNotice error={error && !error.fieldErrors ? error : null} />
      <Section id="workspace" title={t("brand.workspace")}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="wsname" label={t("brand.workspaceName")} error={fe.name?.[0]}>
            <Input id="wsname" value={ws.name} onChange={(e) => setWs({ ...ws, name: e.target.value })} />
          </Field>
          <Field id="tz" label={t("brand.timezone")} error={fe.timezone?.[0]}>
            <select id="tz" className={select} value={ws.timezone} onChange={(e) => setWs({ ...ws, timezone: e.target.value })}>
              {timezones.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {saved === "workspace" ? (
          <Alert tone="success" className="mt-3">
            {t("brand.saved")}
          </Alert>
        ) : null}
        <Button
          variant="secondary"
          className="mt-4"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const res = await saveWorkspace(ws);
              if (res.ok) {
                setSaved("workspace");
                router.refresh();
              } else setError(res.error);
            })
          }
        >
          {t("brand.saveWorkspace")}
        </Button>
      </Section>

      <Section id="brand" title={t("brand.title")} description={t("brand.subtitle")}>
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {text("businessName", t("brand.businessName"))}
            {text("industry", t("brand.industry"))}
          </div>
          <Field id="products" label={t("brand.products")} error={fe.products?.[0]}>
            <textarea id="products" rows={3} className={textarea} value={b.products} onChange={(e) => setB({ ...b, products: e.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            {text("audience", t("brand.audience"))}
            {text("tone", t("brand.tone"))}
          </div>
          <Field id="language" label={t("brand.language")}>
            <select id="language" className={select} value={b.language} onChange={(e) => setB({ ...b, language: e.target.value as BrandValues["language"] })}>
              <option value="hinglish">Hinglish</option>
              <option value="hindi">हिन्दी (Hindi)</option>
              <option value="english">English</option>
            </select>
          </Field>
          <Field id="colours" label={t("brand.colours")} hint={t("brand.coloursHint")} error={Object.entries(fe).find(([k]) => k.startsWith("colours"))?.[1]?.[0]}>
            <Input id="colours" value={b.coloursText} onChange={(e) => setB({ ...b, coloursText: e.target.value })} />
          </Field>
          <div className="space-y-2">
            <p className="text-sm font-medium">{t("brand.logo")}</p>
            <div className="flex flex-wrap items-center gap-3">
              {logo.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logo.url} alt="" className="size-16 rounded-md border border-border object-contain" />
              ) : null}
              <Button variant="secondary" size="sm" onClick={() => setPickLogo(true)}>
                {t("brand.chooseLogo")}
              </Button>
              {logo.id ? (
                <Button variant="ghost" size="sm" onClick={() => setLogo({ id: null, url: null })}>
                  {t("brand.removeLogo")}
                </Button>
              ) : null}
            </div>
            {fe.logoMediaId ? <p className="text-sm text-danger">{fe.logoMediaId[0]}</p> : null}
          </div>
          <Field id="banned" label={t("brand.banned")} hint={t("brand.bannedHint")}>
            <Input id="banned" value={b.bannedText} onChange={(e) => setB({ ...b, bannedText: e.target.value })} />
          </Field>
          <Field id="disclaimers" label={t("brand.disclaimers")} hint={t("brand.disclaimersHint")}>
            <textarea id="disclaimers" rows={3} className={textarea} value={b.disclaimersText} onChange={(e) => setB({ ...b, disclaimersText: e.target.value })} />
          </Field>
          {saved === "brand" ? <Alert tone="success">{t("brand.saved")}</Alert> : null}
          <Button onClick={submitBrand} loading={pending}>
            {t("brand.save")}
          </Button>
        </div>
      </Section>

      <Dialog open={pickLogo} onOpenChange={setPickLogo}>
        <DialogContent title={t("brand.chooseLogo")} className="sm:max-w-3xl">
          <MediaLibrary
            initial={library.items.filter((m) => m.kind === "image")}
            nextCursor={library.nextCursor}
            actions={mediaActions}
            selectable
            selectedIds={logo.id ? [logo.id] : []}
            onToggleSelect={(item) => {
              setLogo({ id: item.id, url: item.thumbUrl ?? item.previewUrl });
              setPickLogo(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
