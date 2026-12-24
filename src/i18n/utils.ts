import en from "./en.json" with { type: "json" };
import traditional from "./zh-hant.json" with { type: "json" };
import zh from "./zh.json" with { type: "json" };
import { confirmedText } from "../lib/placeholders.ts";

import { lookup } from "./catalog.ts";
import { formatMessage, isMarket, tags, type Locale } from "./locales.ts";
// 仅在生成页面时查表，浏览器继续只接收当前页面用到的文字。
const hant = new Map(traditional.entries.map((row) => [row.zh, row.text]));
export function traditionalText(source: string) {
  return hant.get(source.trim())?.trim() || source;
}
export type { Locale } from "./locales.ts";
function translate(source: string, locale: Locale, id?: string) {
  if (!isMarket(locale) || !confirmedText(source)) return source;
  return lookup(locale, source, id) ?? source + " (English)";
}
export interface LocalizedValue {
  en: string | number;
  zh?: string | null;
}

export function localized<T extends string | number>(
  value: { en: T; zh?: string | null },
  locale: Locale = "en",
): T | string {
  if (typeof value.zh === "string" && value.zh.trim()) {
    if (locale === "zh") return value.zh;
    if (locale === "zh-hant") return traditionalText(value.zh);
  }
  return typeof value.en === "string" ? translate(value.en, locale) : value.en;
}

export function confirmedLocalized(
  value: LocalizedValue | undefined | null,
  locale: Locale = "en",
): string | undefined {
  if (!value) return;
  return (
    (locale === "zh-hant" && confirmedText(value.zh)
      ? traditionalText(value.zh!)
      : locale === "zh"
        ? confirmedText(value.zh)
        : undefined) ??
    confirmedText(
      typeof value.en === "string" ? translate(value.en, locale) : value.en,
    )
  );
}

export function t(
  key: string,
  locale: Locale = "en",
  params: Record<string, string | number> = {},
): string {
  const english = (en as Record<string, string>)[key];
  if (english === undefined) throw new Error("缺少界面翻译：" + key);
  const chinese = (zh as Record<string, string>)[key];
  if ((isMarket(locale) || locale === "zh-hant") && key.startsWith("country."))
    return (
      new Intl.DisplayNames([tags[locale]], { type: "region" }).of(
        key.slice(8),
      ) ?? english
    );
  const template =
    locale === "zh-hant" && chinese?.trim()
      ? traditionalText(chinese)
      : locale === "zh" && chinese?.trim()
        ? chinese
        : translate(english, locale, key);
  return formatMessage(template, params);
}
export function pageMessages(locale: Locale, path: string) {
  const prefixes = ["cookie."];
  // 产品页底部也有独立询盘表单，选中产品、验证和错误提示均在浏览器更新。
  const hasForm =
    path === "/contact/" || /^\/products\/[^/]+\/[^/]+\/?$/.test(path);
  if (hasForm)
    prefixes.push(
      "form.",
      "inquiry.toDiscuss",
      "inquiry.quantityPcs",
      "customizer.designAttached",
    );
  if (path === "/inquiry/") prefixes.push("inquiry.");
  if (
    path.startsWith("/customize/") ||
    /\/products\/[^/]+\/pet-coated-(round-rolled-rim-baking|rectangular-rolled-rim|square-rolled-rim)-cups\//.test(
      path,
    )
  )
    prefixes.push("customizer.");
  return Object.fromEntries(
    Object.keys(en)
      .filter((k) => prefixes.some((p) => k.startsWith(p)))
      .map((k) => [k, t(k, locale)]),
  );
}
