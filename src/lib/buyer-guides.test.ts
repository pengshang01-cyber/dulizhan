import { describe, expect, it } from "vitest";
import { site } from "../config/site";
import { locales } from "../i18n/locales";
import copy from "../i18n/guide-copy.json";
import { confirmedLocalized, t } from "../i18n/utils";
import { loadMaterials } from "../../scripts/materials/source";
import octagonal from "../content/products/octagonal-paper-bowls.json";
import boats from "../content/products/boat-shaped-paper-trays.json";
import trays from "../content/products/paper-barbecue-trays.json";
import bowls from "../content/products/round-paper-bowls.json";
import bowlCategory from "../content/categories/paper-bowls-trays.json";
import chart from "../content/blog/cupcake-liner-sizes-chart.json";
import { getFaqs } from "./faq";
import { faqData } from "./seo";
import { buyerGuideText } from "./blog-facts";
import reports from "../content/blog/read-food-contact-reports-for-paper-cups.json";
import imports from "../content/blog/import-baking-packaging-from-china.json";
import quantities from "../content/blog/printed-cupcake-liner-minimum-order-lead-time.json";

describe("buyer guidance", () => {
  it("checks all round bowl sizes against the factory's December 21 update", async () => {
    const { book } = await loadMaterials(".", "");
    const rows = book.specs.filter((r) => r.name === "圆形纸碗");
    const sizes = [4, 5, 6, 7, 8].map((n) => n + " 英寸");
    expect(rows.map((r) => r.size)).toEqual(sizes);
    expect(bowls.sizes.map((r) => r.name.zh)).toEqual(sizes);
    expect(bowls.gsm).toBe(280);
    expect(bowls.material.zh).toBe("PE 淋膜纸");
    for (const item of [bowls, octagonal, trays, boats]) {
      const source = book.specs.filter((r) => r.name === item.title.zh);
      expect(source.length).toBeGreaterThan(0);
      expect(source).toHaveLength(item.sizes.length);
      expect(item.material).toEqual(bowls.material);
      expect(item.gsm).toBe(280);
      for (const row of source)
        expect(row).toMatchObject({
          material: item.material.zh,
          weight: "280",
        });
      for (const size of item.sizes) expect(size.paperWeight).toBe(280);
    }
    for (const [i, row] of rows.entries()) {
      expect(row).toMatchObject({ weight: "280", material: bowls.material.zh });
      expect(bowls.sizes[i].paperWeight).toBe(Number(row.weight));
      expect(bowls.sizes[i].material.zh).toBe(row.material);
    }
  });
  it.each(locales)(
    "keeps the paper weight in product, category and buyer answers in %s",
    (locale) => {
      const moq = confirmedLocalized(bowls.moq, locale)!;
      expect(moq).toBeTruthy();
      expect(moq).not.toMatch(/\d/);
      expect(moq).not.toBe(t("products.pleaseInquire", locale));
      expect(moq).toBe(confirmedLocalized(octagonal.moq, locale));
      const weight = /280 g\/m²/g;
      const material = confirmedLocalized(bowls.buyerPoints[0], locale)!;
      const category = confirmedLocalized(bowlCategory.summary, locale)!;
      expect(material.match(weight)).toHaveLength(1);
      expect(category.match(weight)).toHaveLength(1);
      const answer = getFaqs(locale).find((row) => row.answer.match(weight));
      expect(answer?.answer).toContain(moq);
      expect(answer!.answer.match(/\d+/g)).toEqual([
        "4",
        "5",
        "6",
        "7",
        "8",
        "280",
      ]);
      expect(faqData([answer!])?.mainEntity).toContainEqual({
        "@type": "Question",
        name: answer!.question,
        acceptedAnswer: { "@type": "Answer", text: answer!.answer },
      });
    },
  );
  it.each(["en", "zh", "zh-hant"] as const)(
    "matches the liner conversions and buyer answers in %s",
    (l) => {
      const article =
        l === "en" ? chart.bodyEn : l === "zh" ? chart.bodyZh : chart.bodyHant;
      const lines = article
        .split("\n")
        .filter((s) => /^\| \d+(?:\.\d+)? \/ /.test(s));
      expect(lines).toHaveLength(18);
      for (const line of lines)
        for (const pair of line.split("|").slice(1, 4)) {
          const [mm, inches] = pair.split("/").map(Number);
          expect(inches).toBe(Number((mm / 25.4).toFixed(2)));
        }
      expect(article.split("[liner-measurements]")).toHaveLength(2);
      expect(copy[l].intro).toMatch(/outside|外侧|外側/);
      expect(copy[l].bowl[1][1]).toBe(confirmedLocalized(bowls.moq, l));
      expect(copy[l].bowl).toHaveLength(4);
      expect(copy[l].liner).toHaveLength(6);
    },
  );
  it.each(["en", "zh"] as const)(
    "uses the published samples and order terms in %s",
    (locale) => {
      const body = locale === "en" ? "bodyEn" : "bodyZh";
      const table = buyerGuideText(reports[body], locale);
      for (const doc of site.certificates) {
        if (doc.kind !== "report") continue;
        expect(table).toContain(
          [doc.number, doc.sample[locale], doc.result[locale]].join(" | "),
        );
      }
      const guide = buyerGuideText(imports[body], locale);
      for (const term of [
        site.productionLeadTime,
        site.quotationTerms!,
        site.paymentTerms,
        site.sampleCost,
      ])
        expect(guide).toContain(term[locale]);
      expect(table + guide).not.toContain("{{");
    },
  );
  it("does not silently accept unrelated or missing document fields", () => {
    for (const token of [
      "{{report.fsc-coc.result}}",
      "{{report.none.sample}}",
      "{{site.logo}}",
    ])
      expect(() => buyerGuideText(token, "en")).toThrow("采购指南");
  });
  it.each(locales)(
    "publishes the same quantities in the visible and machine-readable %s answers",
    (locale) => {
      const items = getFaqs(locale);
      const order = items.find(
        (item) => item.answer.includes("5039") && item.answer.includes("11"),
      );
      expect(order).toBeDefined();
      expect(faqData(items)?.mainEntity).toContainEqual({
        "@type": "Question",
        name: order!.question,
        acceptedAnswer: { "@type": "Answer", text: order!.answer },
      });
      const normalized = order!.answer.replace(/[\s,\u2066\u2069]/gu, "");
      for (const pieces of [300000, 240000, 200000]) {
        const zh = pieces / 10000 + "万";
        expect(normalized).toContain(
          locale === "zh"
            ? zh
            : locale === "zh-hant"
              ? zh.replace("万", "萬")
              : String(pieces),
        );
        expect(quantities.bodyEn).toContain(pieces.toLocaleString("en-US"));
        expect(quantities.bodyZh.replaceAll(" ", "")).toContain(zh);
      }
      expect(normalized).toContain("25");
      expect(normalized).not.toContain("{{");
    },
  );
});
