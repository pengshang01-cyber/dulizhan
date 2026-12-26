import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { standardErrors } from "./catalog-inspect";

type Variant = Parameters<typeof standardErrors>[0] & {
  row: number;
  pleats: number | null;
  factoryPhoto?: {
    shape?: string;
    visiblePeaks?: number;
    listedPlane?: string;
  };
};

function variants(slug: string): Variant[] {
  const path = `data/product-specs/catalog/${slug}.json`;
  return JSON.parse(readFileSync(path, "utf8")).variants;
}

describe("12 月 7 日贴尺照和模型", () => {
  it("只把白色星纹杯的 14 个波峰记到能对上尺照的中号", () => {
    const cups = variants("star-fluted-pudding-cups");
    expect(cups.filter((v) => v.factoryPhoto).map((v) => v.row)).toEqual([155]);
    expect(cups.find((v) => v.row === 155)?.factoryPhoto?.visiblePeaks).toBe(
      14,
    );
    const [flame] = variants("flame-paper-baking-cups");
    expect(flame?.factoryPhoto?.visiblePeaks).toBe(4);
    expect(flame?.pleats).toBeNull();
  });

  it("M61 107 双面金方杯通过后保留原照依据，复核整圈卷口外沿", async () => {
    const [v] = variants("double-sided-gold-square-rolled-rim-cups");
    expect(v).toMatchObject({
      row: 132,
      modelLevel: "refined",
      factoryPhoto: { shape: "square-fold" },
      topIncludesRim: true,
      rimMm: 2,
    });
    expect(await standardErrors(v!)).toBeLessThan(0.05);
  });

  it("M61 111 双面金长方杯通过后核对完整卷口并保留工厂转台视频", async () => {
    const [v] = variants("double-sided-gold-rectangular-rolled-rim-cups");
    expect(v).toMatchObject({
      row: 136,
      modelLevel: "refined",
      factoryPhoto: { shape: "square-fold", files: ["03-11-V05"] },
      listedMm: {
        baseLength: 80,
        baseWidth: 40,
        topLength: 110,
        topWidth: 65,
        height: 40,
      },
      topIncludesRim: true,
      rimMm: 3,
    });
    expect(await standardErrors(v!)).toBeLessThan(0.05);
  });

  it.each([
    "square-molded-baking-cups",
    "paper-dessert-cup-lids",
    "mushroom-cup-lids",
  ])("%s 成品文件按工厂登记的杯底、卷口外沿或盖子尺寸核对", async (slug) => {
    const [v] = variants(slug);
    expect(v?.factoryPhoto).toBeDefined();
    expect(v?.modelLevel).toBe("rough");
    expect(await standardErrors(v!)).toBeLessThan(1);
    if (slug === "square-molded-baking-cups") {
      expect(v!.factoryPhoto?.listedPlane).toBe("base");
      expect(v!.modelMm.baseX).toBe(48);
      expect(v!.modelMm.baseY).toBe(48);
    }
  });
});
