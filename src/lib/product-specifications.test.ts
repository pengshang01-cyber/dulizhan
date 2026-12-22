import { describe, expect, it } from "vitest";
import { locales } from "../i18n/locales";
import { confirmedLocalized } from "../i18n/utils";
import moldedCup from "../content/products/rectangular-molded-baking-cups.json";
import whiteLiner from "../content/products/white-cupcake-liners.json";
import basque from "../content/products/coated-basque-baking-cups.json";
import chiffon from "../content/products/chiffon-cake-paper-molds.json";
import {
  formatCartonDimensions,
  formatWeight,
  productSpecifications,
} from "./product-specifications";

const product = {
  material: { en: "   " },
  gsm: "TODO_GSM",
  customizable: "TODO_CUSTOMIZABLE",
  moq: { en: "TODO_MOQ" },
  packaging: { en: "TODO_PACKAGING" },
  leadTime: { en: "[TODO: lead time]" },
  sizes: [{ name: { en: "TODO_SIZE" } }],
};
const defaults = {
  stockMoq: { en: "Ask us about stock minimums" },
  customMoq: { en: "Ask us about custom minimums", zh: "欢迎咨询定制起订量" },
  productionLeadTime: { en: "Contact us for timing", zh: "交期请咨询" },
};

describe("public product specifications", () => {
  it("omits unavailable rows and columns and falls back to the site policies", () => {
    expect(productSpecifications(product, defaults, "en")).toMatchObject({
      rows: [
        ["Minimum order", defaults.stockMoq.en],
        ["Lead time", defaults.productionLeadTime.en],
      ],
      sizes: [],
      columns: [],
      lids: [],
      packages: [],
      hasLids: false,
    });
    expect(
      productSpecifications({ ...product, customizable: true }, defaults, "zh")
        .rows,
    ).toEqual([
      ["起订量", defaults.customMoq.zh],
      ["交期", defaults.productionLeadTime.zh],
    ]);
  });

  it("uses inquiry wording for an unknown minimum and the confirmed lead time", () => {
    expect(
      productSpecifications(product, defaults, "zh", "请询价").rows,
    ).toEqual([
      ["起订量", "请询价"],
      ["交期", defaults.productionLeadTime.zh],
    ]);
    const specific = { ...product, leadTime: { en: "See the signed quote" } };
    expect(
      productSpecifications(specific, defaults, "en", "Please inquire").rows,
    ).toEqual([
      ["Minimum order", "Please inquire"],
      ["Lead time", "See the signed quote"],
    ]);
  });

  it("shows a size minimum only on the matching size row", () => {
    const result = productSpecifications(
      {
        ...product,
        sizes: [
          {
            name: { en: "11 cm" },
            moq: { en: "300,000 pieces; colors of this size may be combined." },
          },
          { name: { en: "11.5 cm" } },
        ],
      },
      defaults,
      "en",
    );
    expect(result.columns.map(([key]) => key)).toContain("sizeMoq");
    expect(result.sizes[0]?.sizeMoq).toContain("300,000");
    expect(result.sizes[1]?.sizeMoq).toBeUndefined();
    expect(result.rows).toContainEqual(["Minimum order", defaults.stockMoq.en]);
  });

  it("keeps the base, top, lid and packing of a rectangular size distinct", () => {
    const result = productSpecifications(
      {
        ...product,
        sizes: [
          {
            name: { en: "Medium", zh: "中号" },
            shape: "rectangular",
            baseLengthMm: 162,
            baseWidthMm: 58,
            topLengthMm: 188,
            topWidthMm: 85,
            heightMm: 60,
            hasLid: true,
            lid: { baseLengthMm: 195, baseWidthMm: 89, heightMm: 25 },
            packages: [
              {
                packaging: { en: "50 pcs / OPP bag", zh: "50 只 / OPP 袋" },
                cartonLoading: { en: "50 pcs × 20 packs", zh: "50 只 × 20 条" },
                cartonSpec: "56 × 45.5 × 39.5",
              },
            ],
          },
        ],
      },
      defaults,
      "zh",
    );
    expect(result.sizes[0]).toMatchObject({
      name: "中号",
      baseDimensions: "162 × 58 mm",
      topDimensions: "188 × 85 mm",
      height: "60 mm",
      lid: "有",
    });
    expect(result.lids[0]).toMatchObject({
      name: "中号",
      baseDimensions: "195 × 89 mm",
      height: "25 mm",
    });
    expect(result.packages[0]).toMatchObject({
      name: "中号",
      cartonLoading: "50 只 × 20 条",
      cartonSpec: "56 × 45.5 × 39.5 cm",
    });
    expect(result.columns.map(([field]) => field)).not.toContain("base");
  });

  it("shows sheet and roll units as supplied", () => {
    const result = productSpecifications(
      {
        ...product,
        sizes: [
          {
            name: { en: "Sheet" },
            shape: "sheet",
            length: 15,
            width: 15,
            lengthUnit: "cm",
            widthUnit: "cm",
          },
          {
            name: { en: "Roll" },
            shape: "roll",
            length: 5,
            width: 30,
            lengthUnit: "m",
            widthUnit: "cm",
          },
        ],
      },
      defaults,
      "en",
    );
    expect(result.sizes[0].overallDimensions).toBe("15 × 15 cm");
    expect(result.sizes[1]).toMatchObject({ width: "30 cm", length: "5 m" });
  });

  it("hides empty default policies and leaves confirmed square dimensions intact", () => {
    const result = productSpecifications(
      {
        ...product,
        sizes: [
          ...product.sizes,
          {
            name: { en: "Square", zh: "TODO_ZH" },
            heightMm: 35,
            specification: { en: "Base 65×65 mm", zh: "底部 65×65 mm" },
          },
        ],
      },
      {
        stockMoq: { en: "" },
        customMoq: { en: "" },
        productionLeadTime: { en: "TODO_LEAD" },
      },
      "zh",
    );
    expect(result.rows).toEqual([]);
    expect(result.columns.map(([column]) => column)).toEqual([
      "name",
      "height",
      "specification",
    ]);
    expect(result.sizes).toHaveLength(1);
    expect(result.sizes[0]).toMatchObject({
      name: "Square",
      height: "35 mm",
      specification: "底部 65×65 mm",
    });
    expect(JSON.stringify(result)).not.toContain("TODO");
  });
});

describe("carton dimensions and shipment weights", () => {
  it.each([
    ["32*32*29", "32 × 32 × 29 cm"],
    ["56 × 45,5 × 39.5 cm", "56 × 45.5 × 39.5 cm"],
    ["550 x 410 x 460 mm", "55 × 41 × 46 cm"],
    ["0.52×0.4×0.44米", "52 × 40 × 44 cm"],
    ["62*38.5*32.5kg", undefined],
  ])("formats carton dimensions %s", (input, expected) => {
    expect(formatCartonDimensions(input)).toBe(expected);
  });

  it.each([
    ["3.65KG", "3.65 kg"],
    ["110克", "110 g"],
    ["7 公斤", "7 kg"],
    ["114.8", undefined],
    ["TODO_WEIGHT", undefined],
  ])("keeps the verified unit for %s", (input, expected) => {
    expect(formatWeight(input)).toBe(expected);
  });
});

describe("工厂确认的品种、尺寸和交期", () => {
  it("白色纸托按压平直径，巴斯克按内口计算", () => {
    expect(whiteLiner.sizes[0]?.name.zh).toBe("压平直径 11 厘米");
    expect(whiteLiner.sizes[0]).not.toHaveProperty("topDiameterMm");
    expect(basque.sizes[0]).toMatchObject({
      baseDiameterMm: 80,
      topDiameterMm: 100,
      heightMm: 50,
    });
    expect(
      basque.buyerPoints.some((item) => item.zh.includes("不含外翻")),
    ).toBe(true);
  });
  it("戚风模三个尺寸只用本色，巴斯克的本色和白色各有一张", () => {
    expect(chiffon.sizes.map((s) => s.name.en)).toEqual([
      "4 in",
      "6 in",
      "8 in",
    ]);
    expect(chiffon.colors.map((c) => c.zh)).toEqual(["本色"]);
    expect(basque.styleGallery.styles.map((s) => s.name.zh)).toEqual([
      "本色",
      "白色",
    ]);
    expect(basque.images[0]?.image).toBe(basque.styleGallery.styles[0]?.image);
    expect(new Set(basque.styleGallery.styles.map((s) => s.image)).size).toBe(
      2,
    );
  });
  it.each(locales)("长方机制杯只接定制，%s 不显示通用现货交期", (locale) => {
    const copy = confirmedLocalized(moldedCup.leadTime, locale);
    expect(copy).toContain("25");
    expect(copy).not.toMatch(/3\s*[-–]\s*7/);
    const { rows } = productSpecifications(
      { ...product, leadTime: moldedCup.leadTime },
      defaults,
      locale,
    );
    expect(rows.map((row) => row[1])).toContain(copy);
    expect(moldedCup.leadTime.zh).toContain("仅接受定制");
  });
});
