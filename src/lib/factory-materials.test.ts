import { describe, expect, it } from "vitest";
import {
  readFile,
  writeFile,
  copyFile,
  mkdtemp,
  mkdir,
  utimes,
  rm,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  loadMaterials,
  approvedWeight,
  confirmed280,
} from "../../scripts/materials/source.ts";
import swatches from "../../scripts/blender/materials/foil-materials.json" with { type: "json" };

describe("工厂材料表", () => {
  it("归档原表，校验副本；日期改变后重新导入三个标签页，工厂原件原样保留", async () => {
    const root = await mkdtemp(join(tmpdir(), "cup-material-")),
      dir = join(root, "data-import");
    try {
      await mkdir(dir);
      const original = await loadMaterials(".", "");
      const local = join(root, "材料与产品关联表.xlsx");
      await copyFile("data-import/" + original.source.file, local);
      await copyFile(local, join(dir, original.source.file));
      await copyFile(
        "data-import/materials-source.json",
        join(dir, "materials-source.json"),
      );
      const day = new Date(
        Date.parse(original.source.sourceModified) + 86400000,
      );
      await utimes(local, day, day);
      const changed = await loadMaterials(root, local);
      expect(changed.source.sha256).toBe(original.source.sha256);
      expect(changed.source.file).not.toBe(original.source.file);
      expect(changed.book).toEqual(original.book);
      expect(await readFile(local)).toEqual(
        await readFile(join(dir, changed.source.file)),
      );
      await expect(
        loadMaterials(root, join(root, "缺失.xlsx")),
      ).rejects.toThrow();
      await writeFile(join(dir, changed.source.file), "damaged");
      await expect(loadMaterials(root, "")).rejects.toThrow("副本");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it("颜色行、四款 280 克和两种斗形盒能从同一份资料找到", async () => {
    const { book } = await loadMaterials(".", "");
    const rows = book.specs.filter((r) => confirmed280.has(r.name));
    expect(rows).toHaveLength(23);
    expect(
      rows.every(
        (r) =>
          r.weight === "280" && r.material === "PE 淋膜纸" && approvedWeight(r),
      ),
    ).toBe(true);
    for (const [name, top, base] of [
      ["方形纸塑盒", "口长135口宽125", "底长120底宽110"],
      ["长方形纸塑盒", "口长190口宽85", "底长175底宽70"],
    ]) {
      const r = book.specs.find((r) => r.name === name)!;
      const value = r.dimensions.replaceAll(" ", "");
      expect(value).toContain(top);
      expect(value).toContain(base);
      expect(value).toContain("35");
    }
    const six = Object.entries(swatches.finishes).filter(([k]) =>
      k.startsWith("double-"),
    );
    expect(six).toHaveLength(6);
    expect(six.map(([, v]) => [v.outside, v.inside])).toEqual([
      ["gold", "gold"],
      ["silver", "silver"],
      ["rosegold", "rosegold"],
      ["champagne", "champagne"],
      ["red", "red"],
      ["red", "gold"],
    ]);
    for (const [key, c] of six) {
      expect(book.colours.some((r) => r.name?.startsWith(c.name))).toBe(true);
      if (key === "double-red-gold") expect(c.outside).not.toBe(c.inside);
    }
  });
  it("核对实际交付模型里外两面的材质", async () => {
    const { book } = await loadMaterials(".", "");
    for (const [slug, sides] of Object.entries(swatches.defaultSurfaces)) {
      const product = JSON.parse(
        await readFile("data/product-specs/catalog/" + slug + ".json", "utf8"),
      );
      for (const v of product.variants as {
        row: number;
        url: string;
        factoryModelApprovedOn?: string;
        displayColor?: { zh: string; swatch: string };
      }[]) {
        const bytes = await readFile("public" + v.url);
        const doc = JSON.parse(
          bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)),
        ) as {
          materials: {
            name: string;
            pbrMetallicRoughness: {
              metallicFactor: number;
              roughnessFactor: number;
              baseColorFactor: number[];
            };
            normalTexture?: { scale?: number };
            extensions?: {
              KHR_materials_clearcoat?: {
                clearcoatFactor: number;
                clearcoatRoughnessFactor: number;
              };
            };
          }[];
        };
        for (const [side, colour] of Object.entries(sides)) {
          const material = doc.materials.find(
            (m) => m.name.split(".")[0] === side,
          )!;
          const m = material.pbrMetallicRoughness;
          if (colour === "gold") {
            const gold = swatches.materials.gold;
            expect(gold.approval.sample).toBe("D");
            expect(m.metallicFactor).toBeCloseTo(gold.metallic);
            expect(m.roughnessFactor).toBeCloseTo(gold.roughness);
            // 逐款签样可变更外层箔色，反光、纸纹、内壁仍逐项核对。
            let channels = gold.renderSrgb;
            if (side === "outside" && v.displayColor) {
              expect(v.factoryModelApprovedOn).toBeTruthy();
              const spec = book.specs.find((r) => r.row === v.row)!;
              expect(spec.name).toBe(product.product.zh);
              expect(spec.colours.split("、")).toContain(v.displayColor.zh);
              const page = JSON.parse(
                await readFile(
                  "src/content/products/" + slug + ".json",
                  "utf8",
                ),
              );
              expect(page.colors).toContainEqual(
                expect.objectContaining(v.displayColor),
              );
              expect(v.displayColor.swatch).toMatch(/^#[a-f0-9]{6}$/i);
              channels = Array.from(
                Buffer.from(v.displayColor.swatch.slice(1), "hex"),
              );
            }
            for (const [i, channel] of channels.entries()) {
              const srgb = channel / 255;
              const linear =
                srgb <= 0.04045
                  ? srgb / 12.92
                  : ((srgb + 0.055) / 1.055) ** 2.4;
              expect(m.baseColorFactor[i]).toBeCloseTo(linear, 5);
            }
            const coat = material.extensions?.KHR_materials_clearcoat;
            expect(coat?.clearcoatFactor).toBeCloseTo(gold.clearcoat.weight);
            expect(coat?.clearcoatRoughnessFactor).toBeCloseTo(
              gold.clearcoat.roughness,
            );
            if (material.normalTexture)
              expect(material.normalTexture.scale).toBeCloseTo(
                gold.normalStrength,
              );
          }
          if (colour === "white-paper") {
            expect(m.metallicFactor).toBe(0);
            expect(Math.min(...m.baseColorFactor.slice(0, 3))).toBeGreaterThan(
              0.85,
            );
          } else expect(m.metallicFactor ?? 1).toBeGreaterThan(0.6);
        }
      }
    }
  });
});
