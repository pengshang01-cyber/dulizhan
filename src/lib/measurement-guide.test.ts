import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { locales } from "../i18n/locales";
import { t } from "../i18n/utils";
import {
  cardDimensions,
  guideRows,
  diagramKind,
  type GuideSource,
} from "./measurement-guide";
import {
  listedProductNotes,
  productSpecifications,
} from "./product-specifications";
import { listedSizes } from "./product-size-fields";
import { site } from "../config/site";
import type { ProductData } from "./products";

const products = readdirSync("src/content/products")
  .filter((file) => file.endsWith(".json"))
  .map(
    (f) =>
      JSON.parse(
        readFileSync("src/content/products/" + f, "utf8"),
      ) as ProductData,
  )
  .filter((p) => !p.draft);
const pick = (slug: string) => products.find((p) => p.slug === slug)!;
describe("按产品量尺寸", () => {
  it("寿司盒只列卷边最外沿，口部内侧和底部未测", () => {
    const sushi = pick("paper-sushi-boxes");
    const spec = productSpecifications(sushi, site, "zh");
    expect(spec.columns.map(([key]) => key)).toEqual([
      "name",
      "outside",
      "lid",
    ]);
    expect(spec.sizes).toHaveLength(8);
    expect(spec.sizes[0]).toMatchObject({
      name: "0号",
      outside: "140 × 80 mm",
      topLength: "请询价",
      topWidth: "请询价",
      baseLength: "请询价",
      baseWidth: "请询价",
      height: "请询价",
      lid: t("products.lidYes", "zh"),
    });
    for (const locale of locales) {
      expect(cardDimensions(sushi, locale)).toContain(
        t("measure.outsideRect", locale),
      );
      expect(guideRows(sushi, locale).rows[0]?.outside).toBe("140 × 80 mm");
    }
  });
  it("080 盒口含折边，只列外沿长宽，不当成内侧净尺寸", () => {
    const box = pick("corrugated-cake-boxes");
    for (const locale of locales) {
      const spec = productSpecifications(box, site, locale);
      expect(spec.columns).toContainEqual(["outside", "measure.outsideRect"]);
      expect(spec.sizes[0]).toMatchObject({
        baseLength: "150 mm",
        baseWidth: "65 mm",
        outside: "172 × 104 mm",
        topLength: t("products.pleaseInquire", locale),
        topWidth: t("products.pleaseInquire", locale),
      });
      expect(spec.sizes[1]).not.toHaveProperty("outside");
    }
  });
  it("九种语言只列在售瓦楞盒的高度和包装，原资料可用于恢复上架", () => {
    const box = pick("corrugated-cake-boxes");
    const visible = { ...box, ...listedSizes(box.sizes) };
    const restored = {
      ...box,
      ...listedSizes(box.sizes.map((s) => ({ ...s, draft: false }))),
    };
    for (const locale of locales) {
      const listed = listedProductNotes(visible, locale);
      const all = listedProductNotes(restored, locale);
      expect(listed.buyerPoints.join(" ")).toContain("50 mm");
      expect(listed.buyerPoints.join(" ")).not.toContain("52 mm");
      expect(all.buyerPoints.join(" ")).toContain("50–52 mm");
      const lines = all.packagingDetails!.split("\n");
      expect(lines[2]).toContain("200×65×52 mm");
      expect(listed.packagingDetails!.split("\n")).toEqual(lines.slice(0, 2));
    }
  });
  it("按整套数据取范围，不能只取第一个规格", () => {
    const liner = pick("greaseproof-cupcake-liners");
    expect(cardDimensions(liner, "zh")).toBe(
      "型号（压平直径） 6–13 cm · 12 个规格",
    );
    expect(
      cardDimensions({ ...liner, sizes: [...liner.sizes].reverse() }, "zh"),
    ).toBe(cardDimensions(liner, "zh"));
    expect(
      cardDimensions(pick("rectangular-molded-baking-cups"), "zh"),
    ).toContain("80–140 mm");
    expect(cardDimensions(pick("tulip-baking-cups"), "zh")).toContain(
      "110–175",
    );
    expect(cardDimensions(pick("baking-parchment-rolls"), "en")).toContain(
      "30–45 cm",
    );
    expect(cardDimensions(pick("round-gold-cake-cards"), "en")).toContain(
      "80–90 mm",
    );
  });
  it("把纸片和纸卷名称里标明的单位拆开，纸卷宽在前", () => {
    const sheet: GuideSource = {
      category: "baking-wrapping-paper",
      slug: "sheets",
      sizes: [{ shape: "sheet", name: { en: "28×38 cm" } }],
    };
    expect(guideRows(sheet, "en").rows[0]).toEqual({
      length: "28 cm",
      width: "38 cm",
    });
    const roll: GuideSource = {
      ...sheet,
      sizes: [{ shape: "roll", name: { en: "30 cm × 60 m" } }],
    };
    expect(guideRows(roll, "zh").rows[0]).toEqual({
      width: "30 cm",
      length: "60 m",
    });
  });
  it("压平直径、外沿与口径分列，不能用其中之一倒推其他尺寸", () => {
    const white = pick("white-cupcake-liners");
    const flatOnly = {
      ...white,
      sizes: [{ shape: "round" as const, name: white.sizes[0]!.name }],
    };
    expect(
      productSpecifications(flatOnly, site, "zh").columns.map(([k]) => k),
    ).toEqual(["flat"]);
    expect(guideRows(flatOnly, "zh").rows[0]).toEqual({
      base: "请询价",
      height: "请询价",
      flat: "11 厘米",
    });
    expect(guideRows(pick("coated-basque-baking-cups"), "zh").rows[0]).toEqual({
      base: "80 mm",
      top: "100 mm",
      height: "50 mm",
    });
    const rolled = pick("pet-coated-round-rolled-rim-baking-cups");
    const index = rolled.sizes.findIndex((s) => s.name.en === "5039");
    expect(guideRows(rolled, "zh").rows[index]).toMatchObject({
      base: "50 mm",
      outside: "69 mm",
      top: "请询价",
      height: "39 mm",
    });
    expect(
      guideRows(pick("flower-shaped-baking-cups"), "zh").rows[0],
    ).toMatchObject({
      base: "请询价",
      lowHeight: "请询价",
      highHeight: "请询价",
    });
  });
  it("盒身、盒盖和纸碗分开，单独给出的长宽归到底部", () => {
    for (const slug of [
      "square-paper-trays-with-lids",
      "rectangular-paper-trays-with-lids",
    ])
      expect(diagramKind(pick(slug))).toBe("box");
    expect(
      guideRows(pick("square-paper-trays-with-lids"), "zh").rows[0],
    ).toMatchObject({
      baseLength: "120 mm",
      baseWidth: "110 mm",
      topLength: "135 mm",
      topWidth: "125 mm",
      height: "35 mm",
    });
    expect(diagramKind(pick("square-paper-box-lids"))).toBe("rectLid");
    expect(diagramKind(pick("round-paper-bowls"))).toBe("bowl");
    expect(
      guideRows(pick("rectangular-parchment-air-fryer-liners"), "zh").rows[0],
    ).toMatchObject({
      baseLength: "205 mm",
      baseWidth: "140 mm",
      height: "45 mm",
      topWidth: "请询价",
    });
  });
  it("印花纸托与补充规格不重叠", () => {
    const main = productSpecifications(
      pick("printed-cupcake-liners"),
      site,
      "zh",
    );
    expect(main.columns.slice(0, 3).map(([k]) => k)).toEqual([
      "flat",
      "base",
      "height",
    ]);
    expect(main.guide?.marks.map((v) => [v.key, v.badge])).toEqual([
      ["flat", "A"],
      ["base", "B"],
      ["height", "C"],
    ]);
    expect(main.sizes).toHaveLength(14);
    expect(guideRows(pick("printed-liner-extra-sizes"), "en").rows).toEqual([
      { flat: "8.5 cm", base: "35 mm", height: "25 mm" },
    ]);
  });
  it("M61 051 白色纸托只列已确认的压平直径、底径和高度，不固定软纸开口", () => {
    const white = pick("white-cupcake-liners");
    expect(
      productSpecifications(white, site, "zh").columns.map(([k]) => k),
    ).toEqual(["flat", "base", "height"]);
    expect(guideRows(white, "zh").rows).toEqual([
      { flat: "11 厘米", base: "50 mm", height: "30 mm" },
    ]);
  });
  it("郁金香杯同一型号保留不同杯底，不把单个重量或未分高低的高度带进表里", () => {
    const p = productSpecifications(pick("tulip-baking-cups"), site, "zh");
    expect(p.sizes).toHaveLength(12);
    expect(p.columns.map(([k]) => k)).toEqual([
      "name",
      "base",
      "top",
      "lowHeight",
      "highHeight",
    ]);
    expect(p.sizes[9]).toMatchObject({
      name: "170",
      base: "60 mm",
      lowHeight: "约 55 mm",
      highHeight: "约 90 mm",
    });
    expect(p.sizes[8]).toMatchObject({
      name: "170",
      base: "50 mm",
      top: "请询价",
      lowHeight: "约 60 mm",
      highHeight: "约 95 mm",
    });
  });
  it("皇冠纸杯分开列尖角和凹处的高度，用工厂确认的数，不写“约”", () => {
    const p = productSpecifications(pick("crown-baking-cups"), site, "zh");
    expect(p.guide?.kind).toBe("petal");
    expect(p.sizes[0]).toMatchObject({
      base: "50 mm",
      top: "75 mm",
      lowHeight: "30 mm",
      highHeight: "55 mm",
    });
  });
  it("长圆底和方底的薄纸托按杯底标长宽，软纸的开口没有固定尺寸就不写数", () => {
    expect(
      guideRows(pick("translucent-chiffon-liners"), "zh").rows[0],
    ).toMatchObject({
      baseLength: "100 mm",
      baseWidth: "50 mm",
      topLength: "117 mm",
      topWidth: "65 mm",
      height: "35 mm",
    });
    for (const [slug, baseLength, baseWidth, height] of [
      ["translucent-oblong-liners", "70 mm", "35 mm", "25 mm"],
      ["translucent-square-liners", "45 mm", "45 mm", "25 mm"],
      ["rectangular-paper-liners", "165 mm", "75 mm", "40 mm"],
    ] as const)
      expect(guideRows(pick(slug), "zh").rows[0], slug).toEqual({
        baseLength,
        baseWidth,
        topLength: "请询价",
        topWidth: "请询价",
        height,
      });
  });
  it("半透明纸托按展开大小排，10 厘米款底径 40、高 30 毫米", () => {
    const { rows } = guideRows(pick("translucent-cupcake-liners"), "zh");
    expect(rows).toHaveLength(9);
    expect(rows[3]).toEqual({
      flat: "10 厘米",
      base: "40 mm",
      height: "30 mm",
    });
  });
  it("九种语言逐行核对纸张尺寸、量法、列名和规格总数", () => {
    for (const product of products) {
      const expected = guideRows(product, "en");
      expect(expected.rows.length, product.slug).toBeGreaterThan(0);
      for (const l of locales) {
        const r = productSpecifications(product, site, l);
        expect(r.sizes.length, product.slug).toBe(product.sizes.length);
        for (const [fields, records] of [
          [r.columns, r.sizes],
          [r.lidColumns, r.lids],
          [r.packageColumns, r.packages],
        ] as const) {
          for (const [field] of fields)
            expect(
              records.some((item) => {
                const v = (item as Record<string, string | undefined>)[field];
                return !!v && v !== t("products.pleaseInquire", l);
              }),
              product.slug + " " + field,
            ).toBe(true);
        }
        const dims = r.sizes.map((row) =>
          r.guide!.marks.map(({ key }) => (row as Record<string, string>)[key]),
        );
        const values = expected.rows.map((row) =>
          expected.guide.marks.map(({ key }) =>
            row[key] === "Please inquire"
              ? t("products.pleaseInquire", l)
              : key === "flat" && (l === "zh" || l === "zh-hant")
                ? row[key]?.replace(/ cm$/, l === "zh" ? " 厘米" : " 公分")
                : row[key]?.replace(/^Approx\. (.*)$/, (_, v) =>
                    t("measure.approx", l, { value: v }),
                  ),
          ),
        );
        expect(dims, product.slug + " " + l).toEqual(values);
        expect(
          r.guide?.marks.every(
            ({ key }) =>
              r.columns.some(([k]) => k === key) ===
              expected.rows.some(
                (row) => !!row[key] && row[key] !== "Please inquire",
              ),
          ),
        ).toBe(true);
        expect(r.columns.map(([, key]) => t(key, l)).join(" ")).not.toMatch(
          /undefined|TODO|\(English\)/,
        );
        if (product.sizes.length > 1)
          expect(cardDimensions(product, l)).toContain(
            String(product.sizes.length),
          );
      }
    }
  });
});
