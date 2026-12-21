import { describe, expect, it } from "vitest";
import { site } from "../config/site";
import { locales } from "../i18n/locales";
import { socialAccounts } from "./social-links";
import {
  breadcrumbData,
  confirmedText,
  configuredOrigin,
  faqData,
  organizationData,
  permanentlyNoindex,
  productData,
  productMeta,
  serializeJsonLd,
} from "./seo";
import rawProduct from "../content/products/plain-cupcake-liners.json";
import type { ProductData } from "./products";

const product = {
  ...rawProduct,
  images: [
    {
      image: {
        src: "/_astro/product-placeholder.webp",
        width: 400,
        height: 400,
        format: "webp",
      },
    },
  ],
} as unknown as ProductData;
describe("truthful bilingual SEO", () => {
  it.each([
    "TODO_NAME",
    "TODO-001",
    "[TODO: company]",
    "Policy: [TODO: lead time]",
    "",
    undefined,
  ])("omits unconfirmed text %s", (value) =>
    expect(confirmedText(value)).toBeUndefined(),
  );
  it("keeps the configured organization URL and omits unconfirmed facts", () => {
    const data = JSON.parse(
      serializeJsonLd(
        organizationData("zh", {
          ...site,
          companyName: { en: "TODO_COMPANY_NAME", zh: "" },
          phone: "",
          email: "TODO_EMAIL",
          logo: "",
          socialLinks: {
            youtube: "TODO_YOUTUBE_URL",
            tiktok: "",
            instagram: "",
            facebook: "",
            pinterest: "",
            linkedin: "",
          },
        }),
      ),
    );
    expect(data["@type"]).toBe("Organization");
    expect(data.url).toBe(site.domain + "/");
    for (const key of ["name", "telephone", "email", "logo", "sameAs"])
      expect(data).not.toHaveProperty(key);
  });
  it("includes only confirmed social URLs and a resolved uploaded logo", () => {
    const config = {
      ...site,
      logo: "../assets/images/site/fixture-logo.png",
      youtubeChannelUrl: "",
      socialLinks: {
        youtube: " https://www.youtube.com/@example-factory ",
        tiktok: "TODO_TIKTOK_URL",
        instagram: "javascript:alert(1)",
        facebook: "",
        pinterest: "https://user:pass@example.test",
        linkedin: "https://www.linkedin.com/company/example-factory/",
      },
    };
    const logo = new URL("/_astro/fixture-logo.webp", site.domain).href;
    const image = new URL("/_astro/factory-exterior-share.webp", site.domain)
      .href;
    const data = JSON.parse(
      serializeJsonLd(organizationData("en", config, logo, image)),
    );
    expect(data).toMatchObject({
      "@id": site.domain + "/#organization",
      logo,
      image,
      sameAs: [
        "https://www.youtube.com/@example-factory",
        "https://www.linkedin.com/company/example-factory/",
      ],
    });
  });
  it("publishes the factory's confirmed facts without turning minimums into exact counts", () => {
    const data = JSON.parse(
      serializeJsonLd(
        organizationData("en", site, undefined, undefined, ["Cupcake Liners"]),
      ),
    );
    expect(data).toMatchObject({
      legalName: site.companyName.en,
      brand: { "@type": "Brand", name: "Junbeili" },
      foundingDate: "2012",
      numberOfEmployees: { "@type": "QuantitativeValue", minValue: 70 },
      knowsAbout: ["Cupcake Liners"],
      contactPoint: {
        contactType: "sales",
        email: site.email,
        telephone: site.phone,
        availableLanguage: [
          "en",
          "zh-CN",
          "es",
          "fr",
          "de",
          "pt-BR",
          "ru",
          "ar",
        ],
      },
      address: {
        addressLocality: "Foshan",
        addressRegion: "Guangdong",
        addressCountry: "China",
      },
    });
    expect(data.numberOfEmployees).not.toHaveProperty("value");
    expect(data.description).toContain("200+");
    const parts = [];
    for (let place = data.location; place; place = place.containedInPlace)
      parts.push(place.name);
    expect(parts).toHaveLength(6);
    expect(parts.join(", ")).toBe(site.factoryAddress.en);
    expect(new Set(data.sameAs)).toEqual(
      new Set([
        site.socialLinks.facebook,
        site.socialLinks.youtube,
        site.youtubeChannelUrl,
      ]),
    );
  });
  it.each(locales)(
    "keeps the public Facebook Page URL intact in the %s icons and sameAs",
    (locale) => {
      const facebook = site.socialLinks.facebook;
      // 后台以后可以换用带用户名的短网址。数字地址必须保留工厂确认的公共主页编号。
      if (new URL(facebook).pathname === "/profile.php") {
        expect(facebook).toBe(
          "https://www.facebook.com/profile.php?id=61597622589396",
        );
      }
      const pages = socialAccounts(site).filter(
        ({ platform }) => platform === "facebook",
      );
      expect(pages.map(({ href }) => href)).toEqual([facebook]);
      const data = JSON.parse(serializeJsonLd(organizationData(locale)));
      expect(
        data.sameAs.filter((url: string) =>
          new URL(url).hostname.endsWith("facebook.com"),
        ),
      ).toEqual([facebook]);
    },
  );
  it("publishes a new profile once and drops aliases and counts when their basis is gone", () => {
    const config = {
      ...site,
      stats: [],
      socialLinks: {
        ...site.socialLinks,
        youtube: "",
        instagram: "https://www.instagram.com/company/",
        linkedin: "https://linkedin.com.invalid/company",
        facebook: "https://www.facebook.com/newname",
      },
    };
    const data = JSON.parse(serializeJsonLd(organizationData("ar", config)));
    expect(data.sameAs).toEqual([
      "https://www.instagram.com/company/",
      "https://www.facebook.com/newname",
    ]);
    expect(data).not.toHaveProperty("numberOfEmployees");
    expect(data).not.toHaveProperty("foundingDate");
  });
  it("uses confirmed Chinese facts from configuration", () => {
    const config = {
      ...site,
      companyName: { en: "Example test company", zh: "测试企业" },
      email: "test@example.test",
    };
    expect(organizationData("zh", config).name).toBe("测试企业");
    expect(organizationData("en", config).email).toBe("test@example.test");
  });
  it("does not invent product offers, ratings, reviews, SKU or placeholder photography", () => {
    const data = JSON.parse(
      serializeJsonLd(
        productData(
          { ...product, material: { en: "TODO_MATERIAL", zh: "" } },
          "zh",
          "https://example.test/zh/product/",
        ),
      ),
    );
    expect(data.name).toBe(rawProduct.title.zh);
    expect(data.description).toBe(rawProduct.summary.zh);
    for (const key of [
      "offers",
      "review",
      "aggregateRating",
      "sku",
      "material",
      "image",
    ])
      expect(data).not.toHaveProperty(key);
    expect(JSON.stringify(data)).not.toContain("TODO");
  });
  it("prefers localized product SEO but generates text when missing or TODO", () => {
    const data = {
      ...product,
      seoTitle: { en: "English title", zh: "中文标题" },
      seoDescription: { en: "TODO_DESCRIPTION", zh: "" },
    };
    expect(productMeta(data, "zh").title).toBe("中文标题");
    expect(productMeta(data, "zh").description).toContain("咨询");
    expect(productMeta(data, "en").description).toContain(rawProduct.title.en);
    expect(productMeta(product, "en").description).toBe(
      rawProduct.seoDescription.en,
    );
  });
  it("omits unconfirmed FAQ answers without changing confirmed visible text", () => {
    const result = faqData([
      { question: "Q?", answer: "[TODO: policy]" },
      { question: "可定制吗？", answer: "可以，请发设计稿。" },
    ]);
    expect(result?.mainEntity).toEqual([
      {
        "@type": "Question",
        name: "可定制吗？",
        acceptedAnswer: { "@type": "Answer", text: "可以，请发设计稿。" },
      },
    ]);
    expect(faqData([{ question: "Q?", answer: "TODO_A" }])).toBeUndefined();
  });
  it("uses Chinese breadcrumb URLs and strips unconfirmed labels", () => {
    const result = breadcrumbData(
      [
        { label: "首页", href: "/" },
        { label: "产品", href: "/products/" },
        { label: "TODO_NAME" },
      ],
      "zh",
      "https://example.test/zh/products/a/",
    );
    expect(result?.itemListElement).toEqual([
      {
        "@type": "ListItem",
        position: 1,
        name: "首页",
        item: "https://example.test/zh/",
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "产品",
        item: "https://example.test/zh/products/",
      },
    ]);
  });
  it("escapes script boundaries but preserves JSON values", () => {
    const value = { name: "</script><script>alert(1)</script>" };
    const serialized = serializeJsonLd(value);
    expect(serialized).not.toContain("<");
    expect(JSON.parse(serialized)).toEqual(value);
  });
  it.each([
    "/inquiry/",
    "/zh/inquiry/",
    "/thank-you/",
    "/zh/thank-you/",
    "/styleguide/",
    "/404.html",
    "/zh/404.html",
    "/zh/404/",
    "/customize/5039/",
    "/zh/customize/5039/",
    "/factory-models/",
    "/quality/",
    "/zh/quality/",
    "/factory-models/m32/main-photos/",
    "/factory-models/m32/",
  ])("excludes %s from sitemap", (path) =>
    expect(permanentlyNoindex(path)).toBe(true),
  );
  it.each(["/custom/", "/zh/custom/"])("keeps %s indexable", (path) => {
    expect(permanentlyNoindex(path)).toBe(false);
  });
  it.each([
    "",
    "TODO_DOMAIN",
    "javascript:alert(1)",
    "https://user:pass@example.test",
  ])("rejects invalid site origin %s", (domain) =>
    expect(configuredOrigin(domain)).toBeUndefined(),
  );
});
