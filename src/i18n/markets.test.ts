import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  compare,
  validateLocales,
  prohibited,
} from "../../scripts/i18n/validate";
import { locales, markets } from "./locales";
import { localePath, localeFromPath } from "./routing";
import { confirmedLocalized, t, pageMessages } from "./utils";
import { blogHref } from "../lib/blog-rules";

describe("published translations", () => {
  it("checks every English and Chinese source against each reviewed snapshot", () => {
    expect(validateLocales()).toEqual([]);
  });
  it("detects dropped variables, changed quantities, blank content and overclaims", () => {
    for (const text of ["", "5039", "5038 {name}"])
      expect(compare({ en: "5039 {name}", text })).toBeTruthy();
    for (const text of [
      "FDA approved",
      "certificación FDA",
      "شهادة FDA",
      "全系列通过 FDA",
      "FDA 认证",
      "FDA-zertifiziert",
      "tous les produits sont certifiés FSC",
    ])
      expect(prohibited.test(text)).toBe(true);
  });
  it.each(markets)(
    "keeps product, category, material and service names aligned with the glossary in %s",
    (locale) => {
      const lines = readFileSync("docs/i18n/glossary.csv", "utf8")
        .trim()
        .split(/\r?\n/);
      const column = lines[0].split(",").indexOf(locale);
      expect(column).toBeGreaterThan(2);
      // 术语表每行一项，引号中的逗号保留在同一格。
      for (const line of lines.slice(1)) {
        const row = Array.from(
          line.matchAll(/(?:^|,)("(?:[^"]|"")*"|[^,]*)/g),
          (m) => m[1].replace(/^"|"$/g, "").replace(/""/g, '"'),
        );
        expect(row).toHaveLength(9);
        expect(row[column]).toBeTruthy();
        if (
          ["产品", "品类", "材料", "工艺及服务", "工艺及工厂"].includes(row[0])
        )
          expect(confirmedLocalized({ en: row[2] }, locale)).toBe(row[column]);
      }
    },
  );
  it.each(markets)(
    "marks new uncatalogued copy in %s and keeps untranslated articles in English",
    (locale) => {
      expect(confirmedLocalized({ en: "Future copy" }, locale)).toBe(
        "Future copy (English)",
      );
      expect(blogHref("post", locale)).toBe("/blog/post/");
      expect(t("customizer.page", locale, { n: 4 })).toContain("4");
    },
  );
  it.each(locales)(
    "includes interactive prompts on each inquiry route in %s",
    (locale) => {
      for (const path of [
        "/contact/",
        "/products/pet-coated-baking-cups/pet-coated-round-cups/",
        "/products/rolled-rim-baking-cups/pet-coated-square-rolled-rim-cups/",
      ]) {
        const messages = pageMessages(locale, path);
        for (const key of [
          "form.selectedProduct",
          "form.verifyReady",
          "form.error.network",
          "form.success",
          "customizer.designAttached",
          "inquiry.toDiscuss",
        ])
          expect(messages[key]).toBe(t(key, locale));
      }
      expect(pageMessages(locale, "/inquiry/")["inquiry.countMany"]).toBe(
        t("inquiry.countMany", locale),
      );
      expect(pageMessages(locale, "/")["form.submit"]).toBeUndefined();
    },
  );
  it.each(locales)("preserves the selected item on %s pages", (locale) => {
    const url = localePath("/es/contact/?product=5039#quote", locale);
    expect(localeFromPath(url)).toBe(locale);
    expect(localePath(url, "en")).toBe("/contact/?product=5039#quote");
    expect(localePath("/fr/products/cupcake-liners/", locale)).toBe(
      (locale === "en" ? "" : "/" + locale) + "/products/cupcake-liners/",
    );
  });
});
