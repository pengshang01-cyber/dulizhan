import { describe, expect, it } from "vitest";
import { site } from "../config/site";
import { locales } from "../i18n/locales";
import copy from "../i18n/guide-copy.json";
import chart from "../content/blog/cupcake-liner-sizes-chart.json";
import { getFaqs } from "./faq";
import { faqData } from "./seo";
import { buyerGuideText } from "./blog-facts";
import reports from "../content/blog/read-food-contact-reports-for-paper-cups.json";
import imports from "../content/blog/import-baking-packaging-from-china.json";
import quantities from "../content/blog/printed-cupcake-liner-minimum-order-lead-time.json";

describe("buyer guidance", () => {
  it.each(["en", "zh", "zh-hant"] as const)(
    "matches the liner conversions and buyer answers in %s",
    (l) => {
      const article =
        l === "en" ? chart.bodyEn : l === "zh" ? chart.bodyZh : chart.bodyHant;
      const lines = article
        .split("\n")
        .filter((s) => /^\| \d+(?:\.\d+)? \/ /.test(s));
      expect(lines).toHaveLength(17);
      for (const line of lines)
        for (const pair of line.split("|").slice(1, 4)) {
          const [mm, inches] = pair.split("/").map(Number);
          expect(inches).toBe(Number((mm / 25.4).toFixed(2)));
        }
      expect(article.split("[liner-measurements]")).toHaveLength(2);
      expect(copy[l].intro).toMatch(/260 g\/m² PE.*280 g\/m² PE/);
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
