import { isLocale, type Locale } from "./locales.ts";
export function localeFromPath(path: string): Locale {
  const code = /^\/([a-z]{2})(?=\/|\?|#|$)/.exec(path)?.[1];
  return isLocale(code) ? code : "en";
}
export function unlocalizedPath(path: string): string {
  return localeFromPath(path) === "en" ? path : path.slice(3) || "/";
}
export function localePath(path: string, locale: Locale): string {
  if (!path.startsWith("/") || path.startsWith("//")) return path;
  const bare = unlocalizedPath(path);
  const normalized = /^[?#]/.test(bare) ? "/" + bare : bare;
  if (normalized.split(/[?#]/)[0].replace(/\/$/, "") === "/styleguide")
    return normalized;
  return locale === "en" ? normalized : "/" + locale + normalized;
}
export function productHref(
  product: { category: string; slug: string },
  locale: Locale = "en",
) {
  return localePath(
    "/products/" + product.category + "/" + product.slug + "/",
    locale,
  );
}
