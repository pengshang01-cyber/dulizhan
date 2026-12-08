import { describe, expect, it, vi } from "vitest";
import { getFaqs } from "./faq";

vi.mock("../config/site", async (importOriginal) => {
  const original = await importOriginal<typeof import("../config/site")>();
  return {
    ...original,
    site: {
      ...original.site,
      stockMoq: { en: "TODO_STOCK_MOQ" },
      certificates: [],
      shippingMethods: { en: "Test delivery option", zh: "测试运输方式" },
    },
  };
});

describe("published buying questions", () => {
  it.each(["en", "zh"] as const)(
    "hides unconfirmed answers and uses the saved policies in %s",
    (locale) => {
      const faqs = getFaqs(locale);
      expect(
        faqs.some(({ question }) =>
          /minimum order quantity|起订量是多少|certificates|查看证书/i.test(
            question,
          ),
        ),
      ).toBe(false);
      expect(
        faqs.some(({ answer }) =>
          answer.includes(
            locale === "en" ? "Test delivery option" : "测试运输方式",
          ),
        ),
      ).toBe(true);
      const terms = faqs.map((row) => row.answer).join(" ");
      for (const term of ["FOB", "EXW", "CIF", "30%", "3–7", "25"])
        expect(terms).toContain(term);
      expect(terms).toContain(
        locale === "en" ? "buyer pays shipping" : "运费由客户承担",
      );
      for (const term of ["PDF", "EPS", "CDR"]) {
        expect(faqs.some(({ answer }) => answer.includes(term))).toBe(true);
      }
    },
  );
});
