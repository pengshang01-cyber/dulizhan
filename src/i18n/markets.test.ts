import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  compare,
  validateLocales,
  prohibited,
} from "../../scripts/i18n/validate";
import { locales, markets, alternateTags, tags } from "./locales";
import { localePath, localeFromPath } from "./routing";
import { confirmedLocalized, t, pageMessages } from "./utils";
import { blogHref } from "../lib/blog-rules";
import { getFaqs } from "../lib/faq";
import { traditionalIssue } from "../../scripts/i18n/traditional";

describe("published translations", () => {
  it("keeps Traditional Chinese on its own path with both regional alternates", () => {
    expect(locales).toHaveLength(9);
    expect(tags.zh).toBe("zh-Hans");
    expect(alternateTags("zh-hant")).toEqual(["zh-Hant", "zh-TW", "zh-HK"]);
    expect(blogHref("cupcake-liner-sizes-chart", "zh-hant")).toBe(
      "/zh-hant/blog/cupcake-liner-sizes-chart/",
    );
    expect(t("nav.home", "zh-hant")).toBe("首頁");
    expect(
      confirmedLocalized(
        { en: "Issuer", zh: "精准通检测认证（广东）有限公司" },
        "zh-hant",
      ),
    ).toBe("精准通检测认证（广东）有限公司");
  });
  it("keeps the approved Traditional Chinese wording in the glossary and rejects previous spellings", () => {
    const glossary = new Map(
      readFileSync("docs/i18n/glossary.csv", "utf8")
        .trim()
        .split(/\r?\n/)
        .slice(1)
        .map((row) => {
          const cells = row.split(",");
          return [cells[1], cells.at(-1)];
        }),
    );
    for (const [zh, hant, wrong] of [
      ["质量检查", "品質檢查", "品品管查"],
      ["质量检查流程", "品質檢查流程", "品品管查流程"],
      ["质检报告", "品質檢查報告", "品管報告"],
      ["屏幕", "螢幕", "屏幕"],
      ["网络", "網路", "網絡"],
      ["保存", "儲存", "保存"],
      ["设备（手机、电脑）", "裝置", "此設備上找不到稿件"],
      ["生产设备", "生產設備", "生產裝置"],
      ["通过 WhatsApp", "透過 WhatsApp", "通過 WhatsApp"],
      ["数组", "陣列", "數組"],
      ["开启", "開啟", "開啓"],
      ["启用", "啟用", "啓用"],
      ["启动", "啟動", "啓動"],
      ["竖排", "直排", "竪排"],
      ["竖纹", "直紋", "竪紋"],
      ["竖条", "直條", "竪條"],
      ["竖褶", "直褶", "竪褶"],
      ["印制", "印製", "印制"],
    ]) {
      expect(glossary.get(zh)).toBe(hant);
      expect(traditionalIssue(hant, zh)).toBe("");
      expect(traditionalIssue(wrong, zh)).toBeTruthy();
    }
    expect(glossary.get("质检")).toBe("品管");
  });
  it("distinguishes quality checks, device prompts, factory equipment and registered names", () => {
    expect(
      traditionalIssue(
        "產品品管區域、品管說明、成型設備、廠房與設備、烘焙設備、此設備的參數組合",
      ),
    ).toBe("");
    expect(traditionalIssue("品管流程", "质量检查流程")).toBeTruthy();
    expect(traditionalIssue("目前設備無法顯示 3D")).toBeTruthy();
    expect(traditionalIssue("目前裝置無法顯示 3D")).toBe("");
    for (const name of [
      "上海赛威认证有限公司",
      "精准通检测认证（广东）有限公司",
    ]) {
      expect(confirmedLocalized({ en: "Issuer", zh: name }, "zh-hant")).toBe(
        name,
      );
      expect(traditionalIssue(name.replace("认证", "認證"), name)).toBeTruthy();
    }
  });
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
      "FDA 認證",
      "全部產品通過",
      "不含 PFAS",
      "FSC 認證產品",
      "FDA-zertifiziert",
      "tous les produits sont certifiés FSC",
    ])
      expect(prohibited.test(text)).toBe(true);
  });
  it.each([...markets, "zh-hant"] as const)(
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
        expect(row).toHaveLength(10);
        expect(row[column]).toBeTruthy();
        if (
          ["产品", "品类", "材料", "工艺及服务", "工艺及工厂"].includes(row[0])
        )
          expect(confirmedLocalized({ en: row[2], zh: row[1] }, locale)).toBe(
            row[column],
          );
      }
    },
  );
  it.each(locales)(
    "ties test reports to the submitted samples throughout the %s site",
    (locale) => {
      const [header, ...rows] = readFileSync(
        "docs/i18n/glossary.csv",
        "utf8",
      ).split(/\r?\n/);
      const term = rows
        .find((row) => row.startsWith("检测,送检样品的检测报告,"))
        ?.split(",")[header.split(",").indexOf(locale)];
      const faq = getFaqs(locale).find((item) =>
        item.link?.href.endsWith("/about/#certificates"),
      );
      expect(term).toBeTruthy();
      expect(t("documents.reports", locale)).toBe(term);
      for (const text of [
        faq?.question,
        faq?.answer,
        t("documents.title", locale),
        t("documents.related", locale),
      ]) {
        expect(text?.toLowerCase()).toContain(term?.toLowerCase());
      }
      expect(faq?.answer).toContain(t("documents.disclaimer", locale));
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
