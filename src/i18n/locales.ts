export const markets = ["es", "fr", "de", "pt", "ru", "ar"] as const;
export const locales = ["en", "zh", "zh-hant", ...markets] as const;
export type Locale = (typeof locales)[number];
export type Market = (typeof markets)[number];
export const names = {
  en: "English",
  zh: "简体中文",
  "zh-hant": "繁體中文",
  es: "Español",
  ar: "العربية",
  ru: "Русский",
  fr: "Français",
  de: "Deutsch",
  pt: "Português",
} as const;
export const tags = {
  en: "en",
  zh: "zh-Hans",
  "zh-hant": "zh-Hant",
  es: "es",
  ar: "ar",
  ru: "ru",
  fr: "fr",
  de: "de",
  pt: "pt-BR",
} as const;
export const openGraph = {
  en: "en_US",
  zh: "zh_CN",
  "zh-hant": "zh_TW",
  es: "es_ES",
  ar: "ar_SA",
  ru: "ru_RU",
  fr: "fr_FR",
  de: "de_DE",
  pt: "pt_BR",
} as const;
export function isLocale(value: unknown): value is Locale {
  return (
    typeof value === "string" && (locales as readonly string[]).includes(value)
  );
}
export function isChinese(locale: string): locale is "zh" | "zh-hant" {
  return locale === "zh" || locale === "zh-hant";
}
export function alternateTags(locale: Locale) {
  return locale === "zh-hant"
    ? [tags[locale], "zh-TW", "zh-HK"]
    : [tags[locale]];
}
export function isMarket(locale: Locale): locale is Market {
  return locale !== "en" && !isChinese(locale);
}
export function documentLocale(): Locale {
  const lang = document.documentElement.lang;
  if (lang === tags["zh-hant"]) return "zh-hant";
  const code = lang.split("-")[0];
  return isLocale(code) ? code : "en";
}
export function assetLanguage(locale: Locale) {
  return locale === "zh" ? "zh" : "en";
}
export const blogLanguage = (locale: Locale) =>
  isChinese(locale) ? locale : "en";
export const articleNote = (locale: Locale) =>
  isMarket(locale) ? " (English)" : "";
export const englishNote = (locale: Locale) =>
  locale !== "en" && assetLanguage(locale) === "en" ? " (English)" : "";
export function formatMessage(
  template: string,
  params: Record<string, string | number> = {},
) {
  return template.replace(/\{(\w+)\}/g, (token, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : token,
  );
}

// 只在显示层隔离型号、温度、尺寸和单位。询盘原文与结构化数据不添加方向控制字符。
export function readingOrder(
  value: string | number | undefined,
  locale: Locale,
) {
  if (locale !== "ar" || typeof value !== "string") return value;
  return value.replace(
    /(?:Ø\s*)?\d+(?:[.,]\d+)*(?:\s*[×x\/–-]\s*\d+(?:[.,]\d+)*)*(?:\s*(?:mm|cm|kg|g\/m²|g|°C(?:\s*\(\d+°F\))?|°F|m²|m|%))?/g,
    (part) => "\u2066" + part + "\u2069",
  );
}
