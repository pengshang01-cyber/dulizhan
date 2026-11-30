import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseProductTechnicalSpec } from "./product-technical-schema";
import { publicTechnicalSpec } from "./product-technical";

const records = "data/product-specs/";
const read = (file: string) => JSON.parse(readFileSync(records + file, "utf8"));

describe("产品技术资料", () => {
  it("新旧记录所有字段均通过来源和结构校验", () => {
    for (const file of readdirSync(records).filter(
      (name) => name.endsWith(".json") && name !== "schema.json",
    )) {
      const raw = read(file);
      expect(parseProductTechnicalSpec(raw)).toEqual(raw);
    }
  });

  it.each([
    { shape: "square", perCorner: 5, cut: [161, 161], direction: undefined },
    {
      shape: "rectangular",
      perCorner: 4,
      cut: [192, 151],
      direction: "clockwise",
    },
  ])(
    "$shape 的成杯实测、刀模外框和屏幕色分别取值",
    ({ shape, perCorner, cut, direction }) => {
      const spec = parseProductTechnicalSpec(
        read("pet-coated-" + shape + "-rolled-rim-cups.json"),
      );
      const variant = spec.variants[0]!;
      expect(variant.forming?.outerCutBoundsMm.value).toEqual({
        length: cut[0],
        width: cut[1],
      });
      expect(spec.blank).toBeUndefined();
      const published = publicTechnicalSpec(spec);
      const body = published.variants[0]!.body;
      expect(body.pleatsPerCorner).toBe(perCorner);
      expect(body.pleatCount).toBe(perCorner * 4);
      expect(body.pleatDirectionTopView).toBe(direction);
      expect(body.geometryMm).not.toHaveProperty("baseCornerRadius");
      expect(body.geometryMm).not.toHaveProperty("topCornerRadius");
      expect(published.variants[0]).not.toHaveProperty("forming");
      expect(spec.colors.every((c) => c.display && c.liningDisplay)).toBe(true);
      expect(
        published.colors.every(
          (c) => c.hex === undefined && c.code === undefined,
        ),
      ).toBe(true);
    },
  );

  it("拒绝四角褶数与总数矛盾的记录", () => {
    const spec = read("pet-coated-rectangular-rolled-rim-cups.json");
    spec.variants[0].body.pleatsPerCorner.value = 5;
    expect(() => parseProductTechnicalSpec(spec)).toThrow(
      "四角的压褶数与总褶数不符",
    );
  });

  it("照片半径带区间和照片出处，公开资料只列实测字段", () => {
    const raw = read("pet-coated-rectangular-rolled-rim-cups.json");
    const spec = parseProductTechnicalSpec(raw);
    expect(spec.modelAppearance?.cornerRadiusMm?.base).toBeUndefined();
    expect(publicTechnicalSpec(spec)).not.toHaveProperty("modelAppearance");
    const top = raw.modelAppearance.cornerRadiusMm.top;
    top.value = top.rangeMm[1] + 1;
    expect(() => parseProductTechnicalSpec(raw)).toThrow("外观圆角");
    top.value = top.rangeMm[0];
    top.source = "workbook-72";
    expect(() => parseProductTechnicalSpec(raw)).toThrow("外观圆角");
  });
});
