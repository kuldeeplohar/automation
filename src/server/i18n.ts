import "server-only";
import { cookies } from "next/headers";
import { LOCALE_COOKIE } from "@/shared/auth/cookies";
import { createTranslator, isLocale, type AppLocale } from "@/shared/i18n/messages";
import { getCurrentUser } from "./session";

/** Signed-in users get their saved language; visitors get the cookie or English. */
export async function getLocale(): Promise<AppLocale> {
  const current = await getCurrentUser().catch(() => null);
  if (current && isLocale(current.user.locale)) return current.user.locale;
  const fromCookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(fromCookie) ? fromCookie : "en";
}

export async function getT() {
  const locale = await getLocale();
  return { locale, t: createTranslator(locale) };
}
