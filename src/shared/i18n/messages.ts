import en from "@messages/en.json";
import hinglish from "@messages/hinglish.json";

export type Messages = typeof en;
export const SUPPORTED_LOCALES = ["en", "hinglish"] as const;
export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

type Leaves<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

export type MessageKey = Leaves<Messages>;

const DICTIONARIES: Record<AppLocale, Messages> = { en, hinglish };

export function isLocale(value: unknown): value is AppLocale {
  return typeof value === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export function getMessages(locale: AppLocale): Messages {
  return DICTIONARIES[locale];
}

function lookup(messages: Messages, key: string): string | undefined {
  let node: unknown = messages;
  for (const part of key.split(".")) {
    if (node && typeof node === "object" && part in node) node = (node as Record<string, unknown>)[part];
    else return undefined;
  }
  return typeof node === "string" ? node : undefined;
}

export type Translator = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Falls back to English, then to the key itself, so a missing string is visible but never crashes. */
export function createTranslator(locale: AppLocale): Translator {
  const messages = getMessages(locale);
  return (key, vars) => {
    const template = lookup(messages, key) ?? lookup(en, key) ?? key;
    if (!vars) return template;
    return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
  };
}
