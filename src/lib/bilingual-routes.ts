export function bilingualRoutes() {
  return (["en", "zh"] as const).map((locale) => ({
    params: { lang: locale === "zh" ? "zh" : undefined },
    props: { locale },
  }));
}
