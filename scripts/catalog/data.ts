import { existsSync, readdirSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { localePath, productHref } from "../../src/i18n/routing.ts";
import {
  confirmedLocalized,
  t,
  type Locale,
  type LocalizedValue,
} from "../../src/i18n/utils.ts";
import { confirmedText } from "../../src/lib/placeholders.ts";
import { modelPosterPaths } from "../../src/lib/model-poster-paths.ts";
import { isPrintProduct, printSizes } from "../../src/lib/print-products.ts";
import {
  listedSizes,
  productSizeFields,
} from "../../src/lib/product-size-fields.ts";
import { measuredOutside } from "../../src/lib/measurement-guide.ts";
import {
  dimensionCells,
  paperGrade,
} from "../../src/lib/product-specifications.ts";
import type { SiteConfig } from "../../src/config/site.ts";

export interface CatalogProduct {
  slug: string;
  title: string;
  imagePath: string;
  href: string;
  sizes: string[];
  material?: string;
  colors: string[];
  customization: string;
}
export interface Catalog {
  locale: Locale;
  companyName: string;
  logoPath?: string;
  contactUrl: string;
  contacts: { label: string; value: string }[];
  categories: { id: string; title: string; products: CatalogProduct[] }[];
}

type ProductSource = {
  slug: string;
  title: LocalizedValue;
  category: string;
  order: number;
  draft?: boolean;
  photoFirst?: boolean;
  images: (string | { image: string })[];
  sizes: unknown[];
  material?: LocalizedValue;
  gsm?: string | number;
  colors?: LocalizedValue[];
  moreColorsOnRequest?: boolean;
  customizable: string | boolean;
};
type CategorySource = { label: LocalizedValue; order: number };
const root = fileURLToPath(new URL("../../", import.meta.url));
const productsDir = join(root, "src/content/products");
const categoriesDir = join(root, "src/content/categories");
const siteDir = join(root, "src/data");

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, "utf8"));
}

function checkedImage(file: string): string {
  const inAssets = relative(join(root, "src/assets/images"), file);
  if (
    isAbsolute(inAssets) ||
    inAssets === ".." ||
    inAssets.startsWith(".." + sep) ||
    /placeholder/i.test(inAssets) ||
    !existsSync(file)
  ) {
    throw new Error("目录图片不存在或不可公开：" + inAssets);
  }
  return file;
}

export function catalogCover(
  product: Pick<ProductSource, "photoFirst" | "slug" | "images">,
) {
  if (!product.photoFirst) {
    const poster = modelPosterPaths(product.slug)
      .map((path) => join(root, path))
      .find(existsSync);
    if (poster) return checkedImage(poster);
  }
  const first = product.images[0];
  return checkedImage(
    resolve(productsDir, typeof first === "string" ? first : first.image),
  );
}

// 产品页和目录先按同一套规则清理尺寸、识别单位；目录的短标签适合纸张宽度。
const labels = [
  ["diameter", "Ø", "直径"],
  ["base", "Base Ø", "底径"],
  ["top", "Rim Ø", "口径"],
  ["baseDimensions", "Base", "底"],
  ["topDimensions", "Top", "口"],
  ["overallDimensions", "L × W", "长×宽"],
  ["width", "W", "宽"],
  ["length", "L", "长"],
  ["height", "H", "高"],
  ["lowHeight", "Low edge", "低边"],
  ["highHeight", "High edge", "高边"],
  ["topWide", "Wide opening", "宽口"],
  ["topNarrow", "Narrow opening", "窄口"],
] as const;

export function sizeLines(
  entries: unknown[],
  locale: Locale,
  slug = "",
): string[] {
  const lines: string[] = [];
  const { sizes } = listedSizes(
    entries.map((entry) => productSizeFields.parse(entry)),
  );
  for (const size of sizes) {
    function line(dimensions: Parameters<typeof dimensionCells>[0]) {
      const cells = dimensionCells(dimensions, locale);
      const parts: string[] = [];
      for (const [key, en, zh] of labels) {
        if (!cells[key]) continue;
        const label =
          key === "topDimensions" &&
          dimensions === size &&
          measuredOutside(slug, size)
            ? t("measure.outsideRect", locale)
            : locale === "en"
              ? en
              : zh;
        parts.push(`${label} ${cells[key]}`);
      }
      if (cells.specification) parts.push(cells.specification);
      return parts.join(" · ");
    }
    const name = confirmedLocalized(size.name, locale);
    const measurements = line(size);
    const body = [name, measurements].filter(Boolean).join(" — ");
    if (body) lines.push(body);
    if (size.lid && size.hasLid !== false) {
      const lid = line(size.lid);
      if (lid)
        lines.push(
          [name, t("products.companionLid", locale), lid]
            .filter(Boolean)
            .join(" — "),
        );
    }
  }
  return lines;
}

function customization(product: ProductSource, locale: Locale) {
  if (product.customizable === true || product.customizable === "true")
    return t("products.customizableLabel", locale);
  if (product.customizable === false || product.customizable === "false")
    return locale === "en" ? "Standard product only" : "供应常规款";
  if (isPrintProduct(product.slug)) {
    const size = printSizes[product.slug];
    return locale === "en" ? `Online design: ${size}` : `可在线定制：${size}`;
  }
  return locale === "en" ? "Please inquire" : "请询价";
}

export function loadCatalog(locale: Locale): Catalog {
  const site = readJson<SiteConfig>(join(siteDir, "site.json"));
  const domain = confirmedText(site.domain);
  const companyName =
    confirmedLocalized(site.companyName, locale) ??
    confirmedLocalized(site.shortName, locale);
  if (!domain || !companyName)
    throw new Error("请先在网站设置中填写公司名称和正式域名");
  const contacts: Catalog["contacts"] = [];
  for (const [label, value] of [
    [locale === "en" ? "Email" : "邮箱", site.email],
    [locale === "en" ? "Phone" : "电话", site.phone],
    ["WhatsApp", site.whatsappNumber],
    [t("contact.wechat", locale), site.wechatId],
    [
      t("contact.address", locale),
      confirmedLocalized(site.factoryAddress, locale),
    ],
    [locale === "en" ? "Website" : "网站", domain],
  ]) {
    const text = confirmedText(value);
    if (label && text) contacts.push({ label, value: text });
  }
  const categories = readdirSync(categoriesDir)
    .filter((f) => f.endsWith(".json"))
    .map((file) => ({
      id: file.slice(0, -5),
      ...readJson<CategorySource>(join(categoriesDir, file)),
    }))
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  const byCategory = new Map(
    categories.map((category) => [category.id, [] as CatalogProduct[]]),
  );
  const products = readdirSync(productsDir)
    .filter((f) => f.endsWith(".json"))
    .map((file) => readJson<ProductSource>(join(productsDir, file)))
    .filter(({ draft }) => !draft)
    .sort(
      (a, b) =>
        a.order - b.order ||
        String(a.title.en).localeCompare(String(b.title.en)),
    );
  for (const product of products) {
    const category = product.category.replace(/\.json$/, "");
    const rows = byCategory.get(category);
    if (!rows) throw new Error("产品所属分类不存在：" + product.slug);
    const colors = (product.colors ?? []).flatMap(
      (color) => confirmedLocalized(color, locale) ?? [],
    );
    if (product.moreColorsOnRequest)
      colors.push(t("products.moreColorsOnRequest", locale));
    rows.push({
      slug: product.slug,
      title:
        confirmedLocalized(product.title, locale) ??
        t("inquiry.productName", locale),
      imagePath: catalogCover(product),
      href: new URL(
        productHref({ category, slug: product.slug }, locale),
        domain,
      ).href,
      sizes: sizeLines(product.sizes, locale, product.slug),
      material:
        [
          confirmedLocalized(product.material, locale),
          paperGrade(product.gsm, locale),
        ]
          .filter(Boolean)
          .join(" · ") || undefined,
      colors,
      customization: customization(product, locale),
    });
  }
  const logo = confirmedText(site.logo);
  return {
    locale,
    companyName,
    logoPath: logo ? checkedImage(resolve(siteDir, logo)) : undefined,
    contactUrl: new URL(localePath("/contact/#quote", locale), domain).href,
    contacts,
    categories: categories
      .filter((c) => byCategory.get(c.id)!.length)
      .map((c) => ({
        id: c.id,
        title: confirmedLocalized(c.label, locale) ?? c.id,
        products: byCategory.get(c.id)!,
      })),
  };
}
