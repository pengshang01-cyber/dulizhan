import { isChinese, type Locale } from "../i18n/locales.ts";
import texts from "../i18n/search-copy.json" with { type: "json" };

// 仅补充简短的搜索文案。已写全的产品介绍、文章标题和页面正文沿用原文。
export function searchCopy(
  path: string,
  locale: Locale,
  title: string,
  description: string,
) {
  const c = texts[locale];
  const zh = isChinese(locale);
  const separator = zh ? "｜" : " | ";
  const brand = zh ? "俊焙利" : "Junbeili";
  const titles: Record<string, string> = c.titles;
  const descriptions: Record<string, string> = c.descriptions;
  const topic = title.split(/\s*[｜|]\s*/)[0];
  const solutions = path.startsWith("/solutions/");
  const products = path.startsWith("/products/") || path.startsWith("/browse/");
  const news = path.startsWith("/blog/");
  const event = path.startsWith("/blog/exhibitions/");
  const short = (s: string) => [...s.trim()].length < (zh ? 15 : 30);
  if (short(title)) {
    if (titles[path]) title = titles[path];
    else if (products) {
      const useful = topic + separator + c.sizes;
      const withBrand = useful + separator + brand;
      title = [...withBrand].length > (zh ? 30 : 60) ? useful : withBrand;
    } else if (solutions)
      title = (
        path === "/solutions/" ? [c.solutions, brand] : [topic, c.solutions]
      ).join(separator);
    else if (event)
      title =
        path === "/blog/exhibitions/"
          ? c.exhibitions + separator + brand
          : c.bakery;
    else if (path === "/blog/") title = c.news + separator + brand;
    else title += separator + brand;
    if (short(title) && !title.includes(brand)) title += separator + brand;
  }
  if ([...description.trim()].length < (zh ? 40 : 70)) {
    const next = event
      ? c.meet
      : news && zh
        ? c.guide
        : solutions
          ? c.help
          : c.buy;
    description =
      descriptions[path] ?? description.trimEnd() + (zh ? "" : " ") + next;
  }
  return { pageTitle: title, pageDescription: description };
}
