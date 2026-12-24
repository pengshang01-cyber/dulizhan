import {
  readCatalogPositions,
  standardErrors,
} from "../../scripts/models/catalog-inspect.ts";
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
  factoryModelApprovedOn?: string;
  pleatReview?: {
    blankMm: number;
    count: number;
    estimated: boolean;
    source: string;
  };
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
  it.each([
    ["square-paper-trays-with-lids", 313, 120, 110, 135, 125],
    ["rectangular-paper-trays-with-lids", 314, 175, 70, 190, 85],
  ] as const)(
    "%s 只展示工厂确认的外侧可印盒身，保留配盖信息",
    async (slug, row, baseLength, baseWidth, topLength, topWidth) => {
      const variants = docs.find((doc) => doc.slug === slug)!.variants;
      const [tray] = catalogChoices(variants);
      expect(tray).toMatchObject({
        row,
        factoryModelApprovedOn: "2026-12-21",
        printable: true,
        printSide: "outside",
        listedMm: { baseLength, baseWidth, topLength, topWidth, height: 35 },
      });
      const product = JSON.parse(
        readFileSync(join("src/content/products", slug + ".json"), "utf8"),
      );
      expect(product.customizable).toBe(true);
      expect(product.sizes[0]).toMatchObject({
        baseLengthMm: baseLength,
        baseWidthMm: baseWidth,
        topLengthMm: topLength,
        topWidthMm: topWidth,
        heightMm: 35,
        hasLid: true,
      });
      const trayError = await standardErrors(
        variants[0] as Variant & Parameters<typeof standardErrors>[0],
      );
      expect(trayError).toBeLessThan(0.001);
    },
  );
  it("M61 080 长方形瓦楞纸盒按含折边的外缘量，盒底和盒口分开核对", async () => {
    const slug = "corrugated-cake-boxes";
    const variants = docs.find((item) => item.slug === slug)!.variants;
    const approved = variants.find((v) => v.row === 310)!;
    expect(catalogChoices(variants)).toContain(approved);
    expect(approved).toMatchObject({
      factoryModelApprovedOn: "2026-12-21",
      printable: true,
      printSide: "outside",
      topIncludesFlaps: true,
      listedMm: {
        baseLength: 150,
        baseWidth: 65,
        topLength: 172,
        topWidth: 104,
        height: 50,
      },
    });
    const product = JSON.parse(
      readFileSync("src/content/products/" + slug + ".json", "utf8"),
    );
    expect(product.customizable).toBe(true);
    expect(product.sizes[0]).toMatchObject({
      baseLengthMm: 150,
      baseWidthMm: 65,
      topLengthMm: 172,
      topWidthMm: 104,
      heightMm: 50,
    });
    const pts = await readCatalogPositions(approved.url);
    const span = (set: number[][], axis: number) => {
      const values = set.map((p) => p[axis]!);
      return Math.max(...values) - Math.min(...values);
    };
    const bottom = pts.filter(([, y]) => y! < 0.01);
    const rim = pts.filter(([, y]) => y! >= 48.5);
    expect(span(bottom, 0)).toBeCloseTo(150, 3);
    expect(span(bottom, 2)).toBeCloseTo(65, 3);
    expect(span(rim, 0)).toBeCloseTo(172, 3);
    expect(span(rim, 2)).toBeCloseTo(104, 3);
    expect(span(pts, 1)).toBeCloseTo(50, 3);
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

  it("七个样板采用逐款核对的褶数，缺口径的样板保留标准档", () => {
    for (const [row, count, level] of [
      [22, 45, "refined"],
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
  it.each([
    ["greaseproof-cupcake-liners", 22],
    ["printed-cupcake-liners", 34],
  ] as const)(
    "M61 %s 的 11 厘米款口径 70 毫米，交付模型有 45 道褶",
    async (slug, row) => {
      const liners = docs.find((d) => d.slug === slug)!.variants;
      const index = liners.findIndex((v) => v.row === row);
      const approved = liners[index]!;
      expect(approved).toMatchObject({
        modelLevel: "refined",
        factoryModelApprovedOn: "2026-12-14",
        pleatPlan: { count: 45 },
      });
      expect(catalogChoices([approved])).toEqual([approved]);
      expect(approved.listedMm).toEqual({
        baseDiameter: 50,
        topDiameter: 70,
        height: 30,
      });
      const product = JSON.parse(
        readFileSync("src/content/products/" + slug + ".json", "utf8"),
      );
      expect(product.sizes[index]).toMatchObject({
        name: { en: "11 cm blank" },
        baseDiameterMm: 50,
        topDiameterMm: 70,
        heightMm: 30,
      });
      expect(product.customizable).toBe(true);
      // 内外两层纸在同一角度到达褶尖，只数一次。
      const points = await readCatalogPositions(approved.url);
      const peaks = new Set(
        points
          .filter(([, y]) => Math.abs(y! - 30) < 0.0001)
          .map(([x, , z]) => Math.round((Math.atan2(z!, x!) * 180) / Math.PI)),
      );
      expect(peaks.size).toBe(45);
    },
  );
  it.each([
    [48, 45, 25],
    [49, 60, 30],
  ] as const)(
    "材料表第 %i 行正方形纸托按杯底标尺寸，软纸开口只用于展示",
    async (row, base, height) => {
      const liners = docs.find(
        (d) => d.slug === "square-paper-liners",
      )!.variants;
      const index = liners.findIndex((v) => v.row === row);
      const approved = liners[index]!;
      expect(approved).toMatchObject({
        id: `${base}x${base}x${height}-mm`,
        modelLevel: "refined",
        factoryModelApprovedOn: "2026-12-15",
        pleatPlan: { count: 24 },
      });
      expect(approved.listedMm).toEqual({
        baseLength: base,
        baseWidth: base,
        height,
      });
      const product = JSON.parse(
        readFileSync("src/content/products/square-paper-liners.json", "utf8"),
      );
      const size = product.sizes[index];
      expect(size).toMatchObject({
        baseLengthMm: base,
        baseWidthMm: base,
        heightMm: height,
      });
      expect(size.topLengthMm).toBeUndefined();
      expect(size.topWidthMm).toBeUndefined();
      expect(product.customizable).toBe(true);
      const points = await readCatalogPositions(approved.url);
      const lip = points.filter(([, y]) => y! > height - 1);
      for (const axis of [0, 2]) {
        const values = lip.map((p) => p[axis]!);
        expect(Math.max(...values) - Math.min(...values)).toBeCloseTo(
          base + (height * 20) / 30,
          2,
        );
      }
    },
  );
  it("铝箔复合纸托只认两端的褶数，中间按展开大小估算，范围外不套用", () => {
    const foil = docs.find((d) => d.slug === "foil-laminated-cupcake-liners")!;
    const rows = foil.variants.map((v) => [
      v.row,
      v.pleatReview?.count,
      v.pleatReview?.estimated,
    ]);
    expect(rows.slice(0, 8)).toEqual([
      [56, 30, false],
      [57, 31, true],
      [58, 31, true],
      [59, 32, true],
      [60, 33, true],
      [61, 34, true],
      [62, 35, true],
      [63, 36, false],
    ]);
    for (const v of foil.variants) {
      if (v.row > 63) {
        expect(v.pleatReview).toBeUndefined();
        continue;
      }
      const review = v.pleatReview!;
      const blank = Number.parseFloat(v.label.en) * 10;
      expect(review.blankMm).toBe(blank);
      expect(review.count).toBe(Math.round(30 + ((blank - 60) * 6) / 45));
      expect(review.source).toContain("2026-12-15");
    }
  });
  it.each([
    [56, 25, 17.5],
    [57, 25, 20],
    [58, 30, 20],
    [59, 35, 20],
    [60, 35, 22.5],
    [61, 40, 25],
    [62, 45, 27.5],
    [63, 45, 30],
  ] as const)(
    "材料表第 %i 行铝箔纸托按确认进度核对网站形状、折数和里外颜色",
    async (row, baseDiameter, height) => {
      const foil = sizes.find((v) => v.row === row)!;
      const plan = foil.pleatReview!;
      expect(foil).toMatchObject({
        factoryModelApprovedOn: "2026-12-15",
        printable: false,
        pleats: plan.count,
        pleatPlan: {
          count: plan.count,
          sourceKind: plan.estimated ? "blank-estimate" : "factory-spec",
        },
        modelLevel: "standard",
        displayColor: { zh: "银色", swatch: "#c0c5ca" },
      });
      if (row > 56)
        expect(foil).toMatchObject({
          approvalMode: row === 57 ? "individual" : "product-wide",
        });
      expect(foil.listedMm).not.toHaveProperty("topDiameter");
      expect(foil.listedMm).toEqual({ baseDiameter, height });
      const points = await readCatalogPositions(foil.url);
      const peaks = new Set(
        points
          .filter(([, y]) => Math.abs(y! - height) < 0.0001)
          .map(([x, , z]) => Math.round((Math.atan2(z!, x!) * 180) / Math.PI)),
      );
      expect(peaks.size).toBe(foil.pleatPlan!.count);
      const bottom = points.filter(([, y]) => Math.abs(y!) < 0.0001);
      for (const axis of [0, 2]) {
        const coords = bottom.map((p) => p[axis]!);
        expect(Math.max(...coords) - Math.min(...coords)).toBeCloseTo(
          baseDiameter,
          3,
        );
      }
      const b = readFileSync("public" + foil.url);
      const glb = JSON.parse(b.toString("utf8", 20, 20 + b.readUInt32LE(12)));
      const [outer, inner] = glb.materials.map(
        (m: {
          pbrMetallicRoughness: {
            metallicFactor: number;
            baseColorFactor: number[];
          };
        }) => m.pbrMetallicRoughness,
      );
      expect(outer.metallicFactor).toBeGreaterThan(0.9);
      expect(inner.metallicFactor).toBe(0);
      for (const [i, channel] of [192, 197, 202].entries()) {
        expect(outer.baseColorFactor[i]).toBeCloseTo(
          ((channel / 255 + 0.055) / 1.055) ** 2.4,
          5,
        );
        expect(inner.baseColorFactor[i]).toBeGreaterThan(0.9);
      }
    },
  );
  it("035 用白底印花的模型，内外两面各有对应的花纹图", () => {
    const liner = sizes.find((v) => v.row === 34)!;
    expect(liner).toMatchObject({
      printExample: { basePaper: "white", side: "outside" },
    });
    const b = readFileSync("public" + liner.url);
    const glb = JSON.parse(b.toString("utf8", 20, 20 + b.readUInt32LE(12)));
    const layers = glb.materials.map(
      (m: {
        name: string;
        pbrMetallicRoughness: { baseColorTexture: { index: number } };
      }) => {
        const texture =
          glb.textures[m.pbrMetallicRoughness.baseColorTexture.index];
        expect(glb.images[texture.source].bufferView).toBeTypeOf("number");
        return [m.name, texture.source];
      },
    );
    const print = Object.fromEntries(layers);
    expect(Object.keys(print).sort()).toEqual(["inside", "outside"]);
    expect(print.inside).not.toBe(print.outside);
  });
  it.each([
    ["four-color-cupcake-liners", 55, 47],
    ["colored-tub-packed-cupcake-liners", 69, 48],
  ] as const)(
    "%s 按照片逐款数褶，示意口径不当实测，签样不改变产品的隐藏状态",
    async (slug, row, count) => {
      const liner = docs.find((doc) => doc.slug === slug)!.variants[0]!;
      expect(liner).toMatchObject({
        row,
        factoryModelApprovedOn: "2026-12-16",
        pleats: count,
        pleatPlan: { count, sourceKind: "factory-photo" },
        printable: true,
        printSide: "outside",
      });
      expect(liner.listedMm).toEqual({ baseDiameter: 50, height: 30 });
      const product = JSON.parse(
        readFileSync("src/content/products/" + slug + ".json", "utf8"),
      );
      expect(product.draft).toBe(true);
      expect(product.customizable).toBe(true);
      expect(product.sizes[0]).toMatchObject({
        baseDiameterMm: 50,
        heightMm: 30,
      });
      expect(product.sizes[0]).not.toHaveProperty("topDiameterMm");
      const points = await readCatalogPositions(liner.url);
      const tips = points.filter(([, y]) => Math.abs(y! - 30) < 0.0001);
      expect(
        new Set(tips.map(([x, , z]) => Math.round(Math.atan2(z!, x!) * 1000)))
          .size,
      ).toBe(count);
      const base = points.filter(([, y]) => Math.abs(y!) < 0.0001);
      for (const axis of [0, 2]) {
        const span = (row: number[][]) => {
          const values = row.map((p) => p[axis]!);
          return Math.max(...values) - Math.min(...values);
        };
        expect(span(base)).toBeCloseTo(50, 3);
        expect(span(points)).toBeCloseTo(70, 3);
      }
    },
  );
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
    expect(round.variants).toHaveLength(8);
    expect(catalogChoices(round.variants)).toEqual(round.variants);
    for (const v of round.variants) expect(v.pleatPlan?.count).toBe(40);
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
