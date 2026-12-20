import { locales, markets } from "../i18n/locales";
export function bilingualRoutes() {
  return locales.map((locale) => ({
    params: { lang: locale === "en" ? undefined : locale },
    props: { locale },
  }));
}
export function marketPaths() {
  return markets.map((locale) => ({
    params: { market: locale },
    props: { locale },
  }));
}
