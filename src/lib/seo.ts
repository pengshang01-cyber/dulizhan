import { companyFigures, factoryLocation } from "./company";
import { socialAccounts } from "./social-links";
import { isMarket, locales, tags } from "../i18n/locales";
import { site, type SiteConfig } from "../config/site";
import { confirmedLocalized, t, type Locale } from "../i18n/utils";
import { localePath, unlocalizedPath } from "../i18n/routing";
import type { ProductData } from "./products";
import { confirmedText } from "./placeholders";
import { configuredOrigin } from "./indexing";
export { confirmedText, configuredOrigin };

export function permanentlyNoindex(path: string) {
  if (path.startsWith("/factory-models/")) return true;
  return /^\/(?:inquiry|thank-you|styleguide|quality|customize\/5039|404(?:\.html)?)\/?$/.test(
    unlocalizedPath(path),
  );
}

const staticPages: Record<string, string> = {
  "/": "home",
  "/products/": "products",
  "/custom/": "custom",
  "/about/": "about",
  "/blog/": "blog",
  "/faq/": "faq",
  "/contact/": "contact",
  "/inquiry/": "inquiry",
  "/thank-you/": "thankYou",
  "/privacy-policy/": "privacy",
  "/styleguide/": "styleguide",
  "/404.html": "notFound",
};
export function staticPageMeta(path: string, locale: Locale) {
  const bare = unlocalizedPath(path);
  const key = staticPages[bare] ?? staticPages[bare + "/"];
  return key
    ? {
        title: t(`seo.${key}.title`, locale),
        description: t(`seo.${key}.description`, locale),
      }
    : undefined;
}

export function productMeta(data: ProductData, locale: Locale) {
  const name = confirmedLocalized(data.title, locale) ?? data.slug;
  const description =
    confirmedLocalized(data.seoDescription, locale) ||
    t("seo.product.description", locale, { name });
  // 部分英文搜索描述与正文共用整段介绍。只在完整首句能独立概括时缩短搜索摘要。
  const first = description.match(/^.{30,153}?[.!?。](?=\s)/u)?.[0];
  return {
    title:
      confirmedLocalized(data.seoTitle, locale) ||
      t("seo.product.title", locale, { name }),
    description:
      isMarket(locale) && description.length > 155 && first
        ? first
        : description,
  };
}

export type StructuredData = Record<string, unknown>;
export function organizationData(
  locale: Locale,
  config: SiteConfig = site,
  logo?: string,
  image?: string,
  categories: string[] = [],
): StructuredData {
  const origin = configuredOrigin(config.domain);
  const { founded, employees, machines } = companyFigures(config);
  const brand = confirmedText(config.shortName.en);
  const email = confirmedText(config.email);
  const telephone = confirmedText(config.phone);
  const equipment = config.stats.find((stat) => stat.id === "machines");
  const label = equipment && confirmedLocalized(equipment.label, locale);
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    ...(origin && { "@id": origin + "/#organization", url: origin + "/" }),
    name: confirmedLocalized(config.companyName, locale),
    legalName: confirmedText(config.companyName.en),
    brand: brand ? { "@type": "Brand", name: brand } : undefined,
    foundingDate: founded,
    knowsAbout: categories,
    numberOfEmployees: employees
      ? { "@type": "QuantitativeValue", minValue: employees }
      : undefined,
    description:
      [
        confirmedLocalized(config.tagline, locale),
        machines && label ? label + " " + machines + "+" : undefined,
      ]
        .filter(Boolean)
        .join(" · ") || undefined,
    ...factoryLocation(config),
    contactPoint:
      email || telephone
        ? {
            "@type": "ContactPoint",
            contactType: "sales",
            email,
            telephone,
            availableLanguage: locales.map((language) => tags[language]),
          }
        : undefined,
    logo: config.logo && confirmedText(config.logo) ? logo : undefined,
    image,
    email,
    telephone,
    sameAs: socialAccounts(config).flatMap(({ href, alias }) =>
      alias ? [href, alias] : [href],
    ),
  };
}

export function productData(
  data: ProductData,
  locale: Locale,
  url: string,
): StructuredData {
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    url,
    name: confirmedLocalized(data.title, locale),
    description: confirmedLocalized(data.summary, locale),
    sku: confirmedText(data.sku),
    material: confirmedLocalized(data.material, locale),
    // 产品结构化数据仅引用已核对产品图。
    image: data.images
      .filter(
        ({ scene, sizeComparison, technicalDrawing, lidView }) =>
          !scene &&
          !sizeComparison &&
          !technicalDrawing &&
          lidView !== "with-lid",
      )
      .map(({ image }) => image)
      .filter(({ src }) => !/placeholder/i.test(src))
      .map(({ src }) => new URL(src, url).href),
  };
}

export function faqData(
  items: { question: string; answer: string }[],
): StructuredData | undefined {
  const mainEntity = items
    .filter(
      ({ question, answer }) =>
        confirmedText(question) && confirmedText(answer),
    )
    .map(({ question, answer }) => ({
      "@type": "Question",
      name: question,
      acceptedAnswer: { "@type": "Answer", text: answer },
    }));
  return mainEntity.length
    ? { "@context": "https://schema.org", "@type": "FAQPage", mainEntity }
    : undefined;
}

export function breadcrumbData(
  items: { label: string; href?: string }[],
  locale: Locale,
  currentUrl: string,
): StructuredData | undefined {
  const valid = items.filter(({ label }) => confirmedText(label));
  if (valid.length < 2) return;
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: valid.map(({ label, href }, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: label,
      item: href
        ? new URL(localePath(href, locale), currentUrl).href
        : currentUrl,
    })),
  };
}

// JSON.stringify 不转义 </script>；CMS 内容必须在 HTML 脚本边界再转义。
export function serializeJsonLd(value: StructuredData) {
  return JSON.stringify(value, (_, item: unknown) =>
    Array.isArray(item) && !item.length ? undefined : item,
  )
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
