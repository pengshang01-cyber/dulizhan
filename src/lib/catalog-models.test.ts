import { standardErrors } from "../../scripts/models/catalog-inspect.ts";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  catalogChoices,
  reviewBuild,
  type CatalogVariant,
} from "./catalog-models.ts";
import { factoryRows } from "../../scripts/models/confirmed-materials.ts";
type Variant = CatalogVariant & {
  row: number;
  estimated: string[];
  missing: string[];
  pleatPlan?: {
    count: number;
    group: string;
    sourceKind: string;
    hasSizeEvidence: boolean;
  };
  grammageGsm: number | string | null;
};
const dir = "data/product-specs/catalog";
const docs = readdirSync(dir).map(
  (f) =>
    JSON.parse(readFileSync(join(dir, f), "utf8")) as {
      slug: string;
      material: { zh: string };
      variants: Variant[];
    },
);
const sizes = docs.flatMap((d) => d.variants);
describe("工厂逐规格确认表", () => {
  it("合并后的 339 个编号都只出现一次，停产品和表里没有的三款不建模", () => {
    expect(sizes.map((v) => v.row).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 347 }, (_, i) => i + 2).filter(
        (n) => ![72, 73, 74, 75, 78, 106, 107, 319].includes(n),
      ),
    );
    expect(docs).toHaveLength(120);
    for (const slug of [
      "window-cake-boxes",
      "mini-rectangular-paper-boxes",
      "paper-sushi-boxes",
      "crown-baking-cups",
      "rectangular-paper-liners",
    ])
      expect(docs.some((d) => d.slug === slug)).toBe(false);
    expect(
      sizes.filter((v) => !v.url.startsWith("/models/catalog/")),
    ).toHaveLength(3);
  });
  it("圆杯与船型杯各保留一个品名，旧表独有的尺寸和原包装仍能找到", () => {
    for (const [slug, count] of [
      ["pet-coated-round-cups", 24],
      ["pet-coated-boat-cups", 5],
    ] as const) {
      const doc = docs.find((p) => p.slug === slug)!;
      expect(doc.variants).toHaveLength(count);
      expect(new Set(doc.variants.map((v) => v.id)).size).toBe(count);
      expect(docs.some((p) => p.slug === slug.slice(4))).toBe(false);
    }
    const circular = docs.find((p) => p.slug === "pet-coated-round-cups")!;
    expect(
      circular.variants
        .filter((v) => [76, 77].includes(v.row))
        .map((v) => v.id),
    ).toEqual(["160x45-mm", "40x25-mm"]);
    for (const [slug, id] of [
      ["pet-coated-round-cups", "80x30-mm"],
      ["pet-coated-boat-cups", "142x50x25-mm"],
    ]) {
      const doc = docs.find((p) => p.slug === slug)!;
      const i = doc.variants.findIndex((v) => v.id === id);
      const p = JSON.parse(
        readFileSync(join("src/content/products", slug + ".json"), "utf8"),
      );
      expect(p.sizes[i].packages).toContainEqual(
        expect.objectContaining({
          cartonLoading: expect.objectContaining({ en: "200 pcs × 20 packs" }),
        }),
      );
    }
  });
  it("publishes the checked dimensions and two different surfaces of the rose-gold cup", () => {
    const item = JSON.parse(
      readFileSync(
        "data/product-specs/catalog/rose-gold-round-rolled-rim-cups.json",
        "utf8",
      ),
    );
    const cup = item.variants[0];
    expect(cup.listedMm).toEqual({
      baseDiameter: 50,
      topDiameter: 70,
      height: 39,
    });
    expect(item.appearance).toMatchObject({
      insideMetallic: true,
      outsideMetallic: false,
    });
    expect(cup.modelMm).toMatchObject({ baseX: 50, topX: 70, height: 39 });
    expect(catalogChoices([cup])).toHaveLength(1);
    expect(cup.pleatPlan.sourceKind).toBe("nearest-base");
  });

  it("七个样板采用工厂给的褶数，缺口径的样板保留标准档", () => {
    for (const [row, count, level] of [
      [22, 40, "standard"],
      [79, 30, "standard"],
      [116, 13, "refined"],
      [117, 18, "refined"],
      [118, 24, "refined"],
      [119, 24, "refined"],
      [121, 29, "refined"],
    ] as const) {
      const v = sizes.find((s) => s.row === row)!;
      expect(v.pleatPlan?.count).toBe(count);
      expect(v.modelLevel).toBe(level);
    }
    for (const v of sizes.filter((s) => s.pleatPlan)) {
      expect(v.modelLevel).not.toBe("rough");
      if (["nearest-base", "missing-base"].includes(v.pleatPlan!.sourceKind)) {
        expect(v.modelLevel).toBe("standard");
        expect(v.missing).toContain("请数一下褶子");
      }
    }
  });
  it("六款 36 个规格逐个有记录，只有能对应实物并通过轮廓检查的才使用新模型", () => {
    type Evidence = {
      row: number;
      match: boolean;
      passed: boolean;
      photo?: string;
      iou?: number;
      foldCount?: number;
    };
    const groups = JSON.parse(
      readFileSync("data-import/m32-photo-review.json", "utf8"),
    ) as { specs: Evidence[] }[];
    const checked = groups.flatMap((g) => g.specs);
    expect(groups).toHaveLength(6);
    expect(new Set(checked.map((s) => s.row)).size).toBe(36);
    expect(checked.some((s) => s.passed)).toBe(true);
    for (const s of checked) {
      const v = sizes.find((v) => v.row === s.row)!;
      if (s.passed) {
        expect(s.match).toBe(true);
        expect(s.iou).toBeGreaterThanOrEqual(0.92);
        expect(v.photoModel).toMatchObject({
          count: s.foldCount,
          photo: s.photo,
          iou: s.iou,
        });
        expect(v.modelLevel).toBe("refined");
        expect(catalogChoices([v])).toEqual([v]);
      } else {
        expect(v.photoModel).toBeUndefined();
        expect(v.modelLevel).toBe(s.row <= 100 ? "standard" : "rough");
      }
    }
  });
  it("表上的材料和克重逐项一致，空白不会变成范围", async () => {
    const byRow = new Map((await factoryRows(".")).map((r) => [r.row, r]));
    const newlyConfirmed = [...byRow.values()].filter((r) =>
      ["八角纸碗", "烧烤纸盘", "船形纸盒", "纸质戚风蛋糕模"].includes(r.name),
    );
    expect(newlyConfirmed).toHaveLength(23);
    expect(
      newlyConfirmed.every(
        (r) => r.grade === 280 && r.material.zh === "PE 淋膜纸",
      ),
    ).toBe(true);
    for (const d of docs) {
      const p = JSON.parse(
        readFileSync("src/content/products/" + d.slug + ".json", "utf8"),
      );
      for (const [i, v] of d.variants.entries()) {
        const r = byRow.get(v.row)!;
        expect(d.material.zh).toBe(r.material.zh);
        expect(v.grammageGsm).toBe(r.grade);
        const option = p.paperOptions?.find(
          (o: { material: { zh: string } }) => o.material.zh === r.material.zh,
        );
        expect(p.sizes[i].paperWeight ?? p.gsm ?? option?.gsm ?? null).toBe(
          r.grade,
        );
        expect(p.sizes[i].thickness ?? null).toEqual(r.thickness);
      }
    }
  });
  it("四款旧模型形状不对先不显示，圆形半透明纸托照常显示", () => {
    const held = sizes.filter((v) => v.modelReviewHold);
    expect(held.map((v) => v.row).sort((a, b) => a - b)).toEqual([
      10, 11, 12, 13,
    ]);
    expect(catalogChoices(held)).toEqual([]);
    expect(catalogChoices(held, true)).toEqual([]);
    expect(catalogChoices(held, false, true)).toEqual(held);
    const round = docs.find((d) => d.slug === "translucent-cupcake-liners")!;
    expect(catalogChoices(round.variants)).toEqual(round.variants);
  });
  it("粗模列明缺什么，公开显示标准和精修规格，预览单独打开", () => {
    for (const v of sizes.filter((v) => v.modelLevel === "rough")) {
      expect(v.missing.length).toBeGreaterThan(0);
      expect(v.estimated.length).toBeGreaterThan(0);
    }
    expect(catalogChoices(sizes)).toEqual(
      sizes.filter(
        (v) =>
          !v.modelReviewHold &&
          v.modelLevel !== "rough" &&
          v.pleatPlan?.hasSizeEvidence !== false &&
          v.url.startsWith("/models/catalog/"),
      ),
    );
    expect(catalogChoices(sizes, false, true)).toEqual(
      sizes.filter((v) => v.url.startsWith("/models/catalog/")),
    );
    expect(
      catalogChoices(sizes, true).filter(
        (v) => v.pleatPlan?.hasSizeEvidence === false,
      ),
    ).toEqual([]);
    expect(
      reviewBuild({
        WORKERS_CI_BRANCH: "main",
        WORKERS_CI: "1",
        MODEL_REVIEW_BUILD: "1",
      }),
    ).toBe(false);
    expect(reviewBuild({ WORKERS_CI_BRANCH: "m31-all-3d-models" })).toBe(true);
  });
  it("新规格都是可加载的压缩实尺寸模型，精修款沿用原文件", () => {
    for (const v of sizes) {
      const buf = readFileSync("public" + v.url);
      expect(buf.toString("utf8", 0, 4)).toBe("glTF");
      if (!v.url.startsWith("/models/catalog/")) {
        expect(v.modelLevel).toBe("refined");
        continue;
      }
      const limit =
        v.pleatPlan?.group === "liner"
          ? 1_500_000
          : v.pleatPlan || v.photoModel
            ? 1_000_000
            : 400_000;
      expect(buf.length).toBeLessThanOrEqual(limit);
      const doc = JSON.parse(
        buf.toString("utf8", 20, 20 + buf.readUInt32LE(12)),
      );
      expect(doc.extensionsRequired).toContain("EXT_meshopt_compression");
      expect(doc.meshes.length).toBeGreaterThan(0);
    }
  });
  it("解开交付的标准模型逐个比对杯口、杯底、高或纸张长宽，误差不超过一毫米", async () => {
    const errors = await Promise.all(
      sizes
        .filter(
          (v) =>
            v.url.startsWith("/models/catalog/") &&
            v.modelLevel !== "rough" &&
            v.pleatPlan?.hasSizeEvidence !== false,
        )
        .map((v) =>
          standardErrors(v as Variant & Parameters<typeof standardErrors>[0]),
        ),
    );
    expect(Math.max(...errors)).toBeLessThanOrEqual(1);
  });
  it("单面金的外壁取实际外壁色块，内壁取金色", () => {
    for (const doc of docs.filter((d) => d.material.zh.includes("单面金"))) {
      const rec = JSON.parse(
        readFileSync(join(dir, doc.slug + ".json"), "utf8"),
      );
      const product = JSON.parse(
        readFileSync("src/content/products/" + doc.slug + ".json", "utf8"),
      );
      expect(rec.appearance.inside).toBe(
        product.colors.find((c: { zh: string }) => c.zh === "金色内壁").swatch,
      );
      expect(rec.appearance.outside).toBe(
        product.colors.find((c: { zh: string }) => c.zh.includes("外壁"))
          .swatch,
      );
      expect(rec.appearance.outsideMetallic).toBe(false);
    }
  });
});
