import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { readCatalogPositions } from "../../scripts/models/catalog-inspect.ts";
import { loadMaterials } from "../../scripts/materials/source.ts";
import cup from "../../data/product-specs/catalog/metallic-molded-baking-cups.json";

describe("工厂确认的金属杯", () => {
  it("四种双面杯只展示工厂表中的六色，机制杯只展示金和银", async () => {
    const { book } = await loadMaterials(".", "");
    const groups = [
      "double-sided-gold-round-rolled-rim-cups",
      "double-sided-gold-square-rolled-rim-cups",
      "double-sided-gold-rectangular-rolled-rim-cups",
      "double-sided-gold-flame-cups",
      cup.slug,
    ];
    for (const slug of groups) {
      const product = JSON.parse(
        await readFile("src/content/products/" + slug + ".json", "utf8"),
      );
      expect(product.moreColorsOnRequest).not.toBe(true);
      const rows = book.specs.filter((row) => row.name === product.title.zh);
      expect(rows.length).toBeGreaterThan(0);
      const expected = [
        ...new Set(rows.flatMap((r) => r.colours.split(/[、，,]/))),
      ];
      expect(expected).toHaveLength(slug === cup.slug ? 2 : 6);
      expect(product.colors.map((c: { zh: string }) => c.zh)).toEqual(expected);
      const styles = product.styleGallery.styles as {
        name: { zh: string };
        image: string;
      }[];
      expect(
        styles.map((s) =>
          slug === cup.slug ? s.name.zh.replace(/色$/, "") : s.name.zh,
        ),
      ).toEqual(expected);
      expect(new Set(styles.map((s) => s.image)).size).toBe(expected.length);
    }
  });

  it.each(cup.variants)(
    "交付的 $id 模型沿杯口一圈实际有 18 个波峰",
    async (v) => {
      const { book } = await loadMaterials(".", "");
      const row = book.specs.find((s) => s.row === v.row)!;
      expect(row.note).toContain("18 个");
      expect(v.rimWaves.count).toBe(18);
      const points = await readCatalogPositions(v.url);
      const rim = new Map<number, number>();
      for (const [x, y, z] of points as [number, number, number][]) {
        if (Math.abs(Math.hypot(x, z) - v.listedMm.topDiameter / 2) > 0.025)
          continue;
        const angle = Math.round(
          ((Math.atan2(z, x) + Math.PI * 2) % (Math.PI * 2)) * 10000,
        );
        rim.set(angle, Math.max(rim.get(angle) ?? -Infinity, y));
      }
      const heights = [...rim.entries()]
        .sort((a, b) => a[0] - b[0])
        .map((p) => p[1]);
      expect(heights.length).toBeGreaterThan(18 * 4);
      expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(1);
      const peaks = heights.filter(
        (h, i) =>
          h > heights[(i + heights.length - 1) % heights.length]! + 0.001 &&
          h > heights[(i + 1) % heights.length]! + 0.001,
      );
      expect(peaks).toHaveLength(18);
    },
  );
});
