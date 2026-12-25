"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { createTranslator, type AppLocale, type Translator } from "./messages";

const I18nContext = createContext<{ locale: AppLocale; t: Translator } | null>(null);

export function I18nProvider({ locale, children }: { locale: AppLocale; children: ReactNode }) {
  const value = useMemo(() => ({ locale, t: createTranslator(locale) }), [locale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useT(): Translator {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useT must be used inside I18nProvider");
  return ctx.t;
}

export function useLocale(): AppLocale {
  return useContext(I18nContext)?.locale ?? "en";
}
