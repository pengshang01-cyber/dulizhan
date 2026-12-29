import {
  readCatalogPositions,
  readRolledFolds,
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
  it.each([
    {
      number: "085",
      slug: "square-coated-paper-boxes",
      row: 315,
      approved: "2026-12-21",
      base: [65, 65],
      rim: [85, 85],
      height: 35,
    },
    {
      number: "086",
      slug: "square-coated-paper-boxes",
      row: 316,
      approved: "2026-12-24",
      base: [95, 95],
      rim: [130, 130],
      height: 50,
    },
    {
      number: "087",
      slug: "rectangular-coated-paper-boxes",
      row: 317,
      approved: "2026-12-24",
      base: [166, 57],
      rim: [187, 87],
      height: 60,
    },
    {
      number: "088",
      slug: "rectangular-coated-paper-boxes",
      row: 318,
      approved: "2026-12-24",
      base: [128, 78],
      rim: [166, 119],
      height: 61,
    },
  ])(
    "M61 $number 淋膜纸盒量到盒口圆边最外侧，外侧可以定制印刷",
    async ({ slug, row, approved, base, rim, height }) => {
      const variants = docs.find((doc) => doc.slug === slug)!.variants;
      const box = variants.find((v) => v.row === row)!;
      expect(catalogChoices(variants)).toContain(box);
      expect(box).toMatchObject({
        factoryModelApprovedOn: approved,
        topIncludesRim: true,
        printable: true,
        printSide: "outside",
        listedMm: {
          baseLength: base[0],
          baseWidth: base[1],
          topLength: rim[0],
          topWidth: rim[1],
          height,
        },
      });
      expect(
        await standardErrors(
          box as Variant & Parameters<typeof standardErrors>[0],
        ),
      ).toBeLessThan(0.001);
    },
  );
  it.each([
    {
      number: "090",
      slug: "rectangular-paper-box-lids",
      row: 320,
      approved: "2026-12-24",
      length: 195,
      width: 89,
      height: 25,
    },
    {
      number: "091",
      slug: "rectangular-paper-box-lids",
      row: 321,
      approved: "2026-12-25",
      length: 173,
      width: 120,
      height: 35,
    },
    {
      number: "092",
      slug: "square-paper-box-lids",
      row: 322,
      approved: "2026-12-25",
      length: 133,
      width: 133,
      height: 35,
    },
    {
      number: "093",
      slug: "square-paper-box-lids",
      row: 323,
      approved: "2026-12-25",
      length: 88,
      width: 88,
      height: 25,
    },
  ])(
    "M61 $number 纸盒盖按下沿和高度核对，透明且不能印刷",
    async ({ slug, row, approved, length, width, height }) => {
      const { variants } = docs.find((d) => d.slug === slug)!;
      const lid = variants.find((v) => v.row === row)!;
      expect(catalogChoices(variants)).toContain(lid);
      expect(lid).toMatchObject({
        factoryModelApprovedOn: approved,
        printable: false,
        listedMm: { baseLength: length, baseWidth: width, height },
      });
      expect(lid.listedMm).not.toHaveProperty("topLength");
      expect(lid.listedMm).not.toHaveProperty("topWidth");
      expect(
        await standardErrors(
          lid as Variant & Parameters<typeof standardErrors>[0],
        ),
      ).toBeLessThan(0.001);
      const file = readFileSync("public" + lid.url);
      const model = JSON.parse(
        file.toString("utf8", 20, 20 + file.readUInt32LE(12)),
      );
      expect(
        model.materials[0].extensions.KHR_materials_transmission
          .transmissionFactor,
      ).toBeGreaterThan(0.9);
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

  const petRim = "pet-coated-round-rolled-rim-baking-cups";
  it.each([
    {
      slug: petRim,
      grammageGsm: 110,
      review: "095B",
      approved: "2026-12-29",
      id: "3830",
      row: 116,
      baseDiameter: 38,
      topDiameter: 50,
      height: 30,
      count: 18,
    },
    {
      slug: petRim,
      grammageGsm: 110,
      review: "096B",
      approved: "2026-12-29",
      id: "4435",
      row: 117,
      baseDiameter: 44,
      topDiameter: 58,
      height: 35,
      count: 20,
    },
    {
      slug: petRim,
      grammageGsm: 110,
      review: "098B",
      approved: "2026-12-29",
      id: "6040",
      row: 119,
      baseDiameter: 60,
      topDiameter: 80,
      height: 40,
      count: 28,
    },
    {
      slug: petRim,
      grammageGsm: 110,
      review: "100B",
      approved: "2026-12-29",
      id: "8928",
      row: 121,
      baseDiameter: 89,
      topDiameter: 103,
      height: 28,
      count: 36,
    },
    {
      slug: "greaseproof-round-rolled-rim-baking-cups",
      grammageGsm: 80,
      review: "101B",
      approved: "2026-12-29",
      id: "3830",
      row: 122,
      baseDiameter: 38,
      topDiameter: 50,
      height: 30,
      count: 18,
    },
    {
      slug: "greaseproof-round-rolled-rim-baking-cups",
      grammageGsm: 80,
      review: "102B",
      approved: "2026-12-29",
      id: "4435",
      row: 123,
      baseDiameter: 44,
      topDiameter: 58,
      height: 35,
      count: 20,
    },
    {
      slug: "greaseproof-round-rolled-rim-baking-cups",
      grammageGsm: 80,
      review: "103B",
      approved: "2026-12-29",
      id: "6040",
      row: 125,
      baseDiameter: 60,
      topDiameter: 80,
      height: 40,
      count: 28,
    },
    {
      slug: "single-sided-gold-round-rolled-rim-cups",
      grammageGsm: 110,
      review: "112B",
      approved: "2026-12-29",
      id: "3830",
      row: 139,
      baseDiameter: 38,
      topDiameter: 50,
      height: 30,
      count: 18,
    },
    {
      slug: "single-sided-gold-round-rolled-rim-cups",
      grammageGsm: 110,
      review: "113B",
      approved: "2026-12-29",
      id: "4435",
      row: 140,
      baseDiameter: 44,
      topDiameter: 58,
      height: 35,
      count: 20,
    },
    {
      slug: "single-sided-gold-round-rolled-rim-cups",
      grammageGsm: 110,
      review: "114",
      approved: "2026-12-26",
      id: "5039",
      row: 141,
      baseDiameter: 50,
      topDiameter: 68,
      height: 39,
      count: 18,
    },
    {
      slug: "single-sided-gold-round-rolled-rim-cups",
      grammageGsm: 110,
      review: "115B",
      approved: "2026-12-29",
      id: "6040",
      row: 142,
      baseDiameter: 60,
      topDiameter: 80,
      height: 40,
      count: 28,
    },
    {
      slug: "single-sided-gold-round-rolled-rim-cups",
      grammageGsm: 110,
      review: "116B",
      approved: "2026-12-29",
      id: "44x35-mm-top-58-mm",
      row: 143,
      baseDiameter: 44,
      topDiameter: 58,
      height: 35,
      count: 20,
    },
    {
      slug: "single-sided-gold-round-rolled-rim-cups",
      grammageGsm: 110,
      review: "117",
      approved: "2026-12-26",
      id: "50x39-mm-top-68-mm",
      row: 144,
      baseDiameter: 50,
      topDiameter: 68,
      height: 39,
      count: 18,
    },
    {
      slug: "double-sided-gold-round-rolled-rim-cups",
      grammageGsm: 110,
      review: "118B",
      approved: "2026-12-29",
      id: "3830",
      row: 145,
      baseDiameter: 38,
      topDiameter: 50,
      height: 30,
      count: 18,
      printable: false,
    },
    {
      slug: "double-sided-gold-round-rolled-rim-cups",
      grammageGsm: 110,
      review: "119B",
      approved: "2026-12-29",
      id: "4435",
      row: 146,
      baseDiameter: 44,
      topDiameter: 58,
      height: 35,
      count: 20,
      printable: false,
    },
    {
      slug: "double-sided-gold-round-rolled-rim-cups",
      grammageGsm: 110,
      review: "121B",
      approved: "2026-12-29",
      id: "6040",
      row: 148,
      baseDiameter: 60,
      topDiameter: 80,
      height: 40,
      count: 28,
      printable: false,
    },
  ])(
    "M61 $review 卷口杯 $id 按材料表核对印刷面，模型整圈有 $count 道褶",
    async ({
      slug,
      grammageGsm,
      review,
      approved = "2026-12-25",
      id,
      row,
      baseDiameter,
      topDiameter,
      height,
      count,
      printable = true,
    }) => {
      const cup = docs
        .find((doc) => doc.slug === slug)!
        .variants.find((v) => v.row === row)!;
      expect(cup).toMatchObject({
        id,
        factoryModelApprovedOn: approved,
        listedMm: { baseDiameter, topDiameter, height },
        grammageGsm,
        pleats: count,
        pleatPlan: { count, sourceKind: "factory-spec" },
        printable,
      });
      if (printable) {
        expect(cup).toMatchObject({ printSide: "outside" });
      } else {
        expect(cup).not.toHaveProperty("printSide");
      }
      expect(catalogChoices([cup])).toEqual([cup]);
      if (review.endsWith("B")) {
        const counts = Array(5).fill(count);
        expect(await readRolledFolds(cup.url, height)).toEqual({
          outside: counts,
          inside: counts,
        });
        expect(
          await standardErrors(
            cup as Variant & Parameters<typeof standardErrors>[0],
          ),
        ).toBeLessThanOrEqual(0.05);
        return;
      }
      // 取杯壁中段，按最外层的折脊分组。同一道褶的相邻顶点只计一次。
      const ring = (await readCatalogPositions(cup.url))
        .filter(([, y]) => Math.abs(y! - height / 2) < 1)
        .map(([x, , z]) => ({
          radius: Math.hypot(x!, z!),
          angle: (Math.atan2(z!, x!) * 180) / Math.PI,
        }));
      const outer = Math.max(...ring.map((p) => p.radius));
      const edges = ring
        .filter((p) => p.radius > outer - 0.12)
        .map((p) => p.angle)
        .sort((a, b) => a - b);
      const groups = edges.filter(
        (angle, i) => (angle - edges.at(i - 1)! + 360) % 360 > 8,
      );
      expect(groups).toHaveLength(count);
    },
  );
  it("M61 097 的 5039 沿用定制用模型，电脑和手机都符合实测尺寸", async () => {
    const slug = "pet-coated-round-rolled-rim-baking-cups";
    const cup = docs
      .find((doc) => doc.slug === slug)!
      .variants.find((v) => v.row === 118)!;
    expect(cup).toMatchObject({
      id: "5039",
      url: `/models/${slug}/5039.glb`,
      factoryModelApprovedOn: "2026-12-25",
      listedMm: { baseDiameter: 50, topDiameter: 69, height: 39 },
      grammageGsm: 110,
      rimMm: 2,
      pleats: 24,
      pleatPlan: { count: 24, sourceKind: "factory-spec", stockModel: true },
      printable: true,
      printSide: "outside",
    });
    // 5039 有独立的定制入口，不能在普通规格选择里重复出现。
    expect(catalogChoices([cup])).toEqual([]);
    for (const url of [cup.url, `/models/${slug}/5039-phone.glb`]) {
      const spec = { ...cup, url } as Variant &
        Parameters<typeof standardErrors>[0];
      expect(await standardErrors(spec)).toBeLessThan(0.05);
    }
  });
  it.each([
    { row: 139, id: "3830", pleats: 18, rimMm: 1.45 },
    { row: 140, id: "4435", pleats: 20, rimMm: 1.68 },
    { row: 142, id: "6040", pleats: 28, rimMm: 2.32 },
    { row: 143, id: "44x35-mm-top-58-mm", pleats: 20, rimMm: 1.68 },
  ])(
    "M61 单面金圆杯 $id 沿用 110 号确认的白色外壁与金色内壁",
    ({ row, pleats, rimMm }) => {
      const cup = sizes.find((v) => v.row === row)!;
      expect(cup).toMatchObject({
        modelLevel: "refined",
        displayColor: { zh: "白色外壁", swatch: "#ffffff" },
        pleats,
        rimMm,
      });
      const materials = (url: string) => {
        const bytes = readFileSync("public" + url);
        return JSON.parse(
          bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)),
        ).materials;
      };
      expect(materials(cup.url)).toEqual(
        materials(sizes.find((v) => v.row === 135)!.url),
      );
    },
  );
  it("M61 114 单面金 5039 与 117 报价款分别通过红外壁、金内壁和 18 道褶", () => {
    const cup = sizes.find((v) => v.row === 141)!;
    expect(cup).toMatchObject({
      modelLevel: "refined",
      displayColor: { zh: "红色外壁", swatch: "#c33938" },
      pleats: 18,
      rimMm: 1.97,
    });
    const materials = (url: string) => {
      const bytes = readFileSync("public" + url);
      return JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)))
        .materials;
    };
    expect(materials(cup.url)).toEqual(
      materials(sizes.find((v) => v.row === 131)!.url),
    );
    const quote = sizes.find((v) => v.row === 144)!;
    expect(quote).toMatchObject({
      id: "50x39-mm-top-68-mm",
      modelLevel: "refined",
      displayColor: { zh: "红色外壁", swatch: "#c33938" },
      pleats: 18,
      rimMm: 1.97,
      pleatPlan: { factorySource: "工厂 2026-12-26 对照确认，M61 第 117 号" },
    });
    expect(quote.url).not.toBe(cup.url);
    expect(materials(quote.url)).toEqual(materials(cup.url));
  });
  it.each([
    { review: "118B", row: 145, id: "3830", pleats: 18, rimMm: 1.45 },
    { review: "119B", row: 146, id: "4435", pleats: 20, rimMm: 1.68 },
    { review: "121B", row: 148, id: "6040", pleats: 28, rimMm: 2.32 },
  ])(
    "M61 $review 双面金 $id 的里外金色与已通过的双面金长方杯一致",
    ({ row, id, pleats, rimMm }) => {
      const cup = sizes.find((v) => v.row === row)!;
      expect(cup).toMatchObject({
        id,
        modelLevel: "refined",
        pleats,
        rimMm,
        printable: false,
      });
      const materials = (url: string) => {
        const bytes = readFileSync("public" + url);
        return JSON.parse(
          bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)),
        ).materials;
      };
      expect(materials(cup.url)).toEqual(
        materials(sizes.find((v) => v.row === 136)!.url),
      );
    },
  );
  it("M61 111 双面金长方杯每角四折，内外沿用 107 号金色，不能印刷", () => {
    const cup = sizes.find((v) => v.row === 136)!;
    expect(cup).toMatchObject({
      factoryModelApprovedOn: "2026-12-26",
      modelLevel: "refined",
      printable: false,
      grammageGsm: 110,
      pleats: 16,
      pleatPlan: { count: 16, sourceKind: "factory-family" },
      cornerFolds: { perCorner: 4, straightSides: 0 },
    });
    expect(cup).not.toHaveProperty("printSide");
    expect(catalogChoices([cup])).toEqual([cup]);
    const gold = sizes.find((v) => v.row === 132)!;
    const materials = (url: string) => {
      const bytes = readFileSync("public" + url);
      const doc = JSON.parse(
        bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)),
      );
      return Object.fromEntries(
        doc.materials.map(
          (m: { name: string; pbrMetallicRoughness: unknown }) => [
            m.name,
            m.pbrMetallicRoughness,
          ],
        ),
      );
    };
    const approvedGold = materials(gold.url).inside;
    expect(approvedGold).toBeDefined();
    expect(materials(cup.url)).toMatchObject({
      outside: approvedGold,
      inside: approvedGold,
    });
  });
  it("M61 110 单面金长方杯外白内金，每角四折，外侧可印", async () => {
    const slug = "single-sided-gold-rectangular-rolled-rim-cups";
    const cup = docs
      .find((doc) => doc.slug === slug)!
      .variants.find((v) => v.row === 135)!;
    expect(cup).toMatchObject({
      modelLevel: "refined",
      factoryModelApprovedOn: "2026-12-25",
      displayColor: { zh: "白色外壁", swatch: "#ffffff" },
      listedMm: {
        baseLength: 80,
        baseWidth: 40,
        topLength: 110,
        topWidth: 65,
        height: 40,
      },
      grammageGsm: 110,
      rimMm: 3,
      topIncludesRim: true,
      pleats: 16,
      cornerFolds: { perCorner: 4, straightSides: 0 },
      printable: true,
      printSide: "outside",
    });
    expect(catalogChoices([cup])).toEqual([cup]);
    const spec = cup as Variant & Parameters<typeof standardErrors>[0];
    expect(await standardErrors(spec)).toBeLessThan(0.05);
    const bytes = readFileSync("public" + cup.url);
    const { materials } = JSON.parse(
      bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)),
    );
    const side = (name: string) =>
      materials.find((m: { name: string }) => m.name === name);
    expect(side("outside").pbrMetallicRoughness).toMatchObject({
      baseColorFactor: [1, 1, 1, 1],
      metallicFactor: 0,
    });
    expect(side("inside").extras.factory_sample).toBe("D");
  });
  it("M61 109 展示工厂通过的白色防油纸长方杯，按含卷边的外口核对尺寸", async () => {
    const slug = "greaseproof-rectangular-rolled-rim-cups";
    const doc = docs.find((entry) => entry.slug === slug)!;
    const cup = doc.variants.find((v) => v.row === 134)!;
    expect(doc).toMatchObject({
      material: { zh: "防油纸，不带淋膜" },
      appearance: { outside: "#ffffff", inside: "#ffffff", finish: "paper" },
    });
    expect(cup).toMatchObject({
      url: `/models/catalog/${slug}/80x40x40-mm.glb`,
      modelLevel: "refined",
      factoryModelApprovedOn: "2026-12-25",
      listedMm: {
        baseLength: 80,
        baseWidth: 40,
        topLength: 110,
        topWidth: 65,
        height: 40,
      },
      grammageGsm: 80,
      rimMm: 3,
      topIncludesRim: true,
      pleats: 16,
      cornerFolds: { perCorner: 4, straightSides: 0 },
      printable: true,
      printSide: "outside",
    });
    expect(catalogChoices([cup])).toEqual([cup]);
    const spec = cup as Variant & Parameters<typeof standardErrors>[0];
    expect(await standardErrors(spec)).toBeLessThan(0.05);
  });
  it("M61 108 仍用原定制入口，长方杯四角各四道折，外侧可印", () => {
    const slug = "pet-coated-rectangular-rolled-rim-cups";
    const cup = docs
      .find((doc) => doc.slug === slug)!
      .variants.find((v) => v.row === 133)!;
    expect(cup).toMatchObject({
      id: "80x40x40",
      url: `/models/${slug}/80x40x40.glb`,
      modelLevel: "refined",
      factoryModelApprovedOn: "2026-12-25",
      listedMm: {
        baseLength: 80,
        baseWidth: 40,
        topLength: 110,
        topWidth: 65,
        height: 40,
      },
      grammageGsm: 110,
      rimMm: 3,
      pleats: 16,
      cornerFolds: { perCorner: 4, straightSides: 0 },
      printable: true,
      printSide: "outside",
    });
    expect(catalogChoices([cup])).toEqual([]);
  });
  it("M61 104 保留已确认的方杯定制模型，四角各五折，外侧可印", () => {
    const slug = "pet-coated-square-rolled-rim-cups";
    const cup = docs
      .find((doc) => doc.slug === slug)!
      .variants.find((v) => v.row === 129)!;
    expect(cup).toMatchObject({
      id: "65x65x35",
      url: `/models/${slug}/65x65x35.glb`,
      factoryModelApprovedOn: "2026-12-25",
      listedMm: {
        baseLength: 65,
        baseWidth: 65,
        topLength: 85,
        topWidth: 85,
        height: 35,
      },
      grammageGsm: 110,
      rimMm: 2,
      pleats: 20,
      cornerFolds: { perCorner: 5, straightSides: 0 },
      printable: true,
      printSide: "outside",
    });
    expect(catalogChoices([cup])).toEqual([]);
  });
  it.each([
    ["greaseproof-square-rolled-rim-cups", 130, 80],
    ["single-sided-gold-square-rolled-rim-cups", 131, 110],
  ] as const)(
    "M61 105、106 方杯每角五折，按工厂确认稿显示 %s",
    async (slug, row, gsm) => {
      const cup = docs
        .find((doc) => doc.slug === slug)!
        .variants.find((v) => v.row === row)!;
      expect(cup).toMatchObject({
        factoryModelApprovedOn: "2026-12-25",
        modelLevel: "refined",
        pleats: 20,
        cornerFolds: { perCorner: 5, straightSides: 0 },
        grammageGsm: gsm,
        printable: true,
        printSide: "outside",
        pleatPlan: { count: 20, sourceKind: "factory-family" },
        listedMm: {
          baseLength: 65,
          baseWidth: 65,
          topLength: 85,
          topWidth: 85,
          height: 35,
        },
      });
      expect(catalogChoices([cup])).toEqual([cup]);
      const spec = cup as Variant & Parameters<typeof standardErrors>[0];
      expect(await standardErrors(spec)).toBeLessThan(0.05);
    },
  );
  it("M61 107 双面金方杯内外同色，每角五道折，不能印刷", async () => {
    const cup = docs
      .find((d) => d.slug === "double-sided-gold-square-rolled-rim-cups")!
      .variants.find((v) => v.row === 132)!;
    expect(cup).toMatchObject({
      factoryModelApprovedOn: "2026-12-25",
      modelLevel: "refined",
      printable: false,
      grammageGsm: 110,
      pleats: 20,
      pleatPlan: { count: 20, sourceKind: "factory-family" },
      cornerFolds: { perCorner: 5, straightSides: 0 },
      listedMm: {
        baseLength: 65,
        baseWidth: 65,
        topLength: 85,
        topWidth: 85,
        height: 35,
      },
    });
    expect(cup).not.toHaveProperty("printSide");
    expect(catalogChoices([cup])).toEqual([cup]);
    expect(
      await standardErrors(
        cup as Variant & Parameters<typeof standardErrors>[0],
      ),
    ).toBeLessThan(0.05);
    const bytes = readFileSync("public" + cup.url);
    const { materials } = JSON.parse(
      bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)),
    );
    const sides = new Map<string, unknown>(
      materials.map((m: { name: string; pbrMetallicRoughness: unknown }) => [
        m.name,
        m.pbrMetallicRoughness,
      ]),
    );
    expect(sides.get("outside")).toBeDefined();
    expect(sides.get("inside")).toEqual(sides.get("outside"));
  });
  it("M61 106 的外壁保持红色纸面，内壁和卷边用工厂选定的 D 金", () => {
    const cup = sizes.find((v) => v.row === 131)!;
    expect(cup).toMatchObject({
      displayColor: { zh: "红色外壁", swatch: "#c33938" },
    });
    const bytes = readFileSync("public" + cup.url);
    const doc = JSON.parse(
      bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)),
    );
    const side = (name: string) =>
      doc.materials.find((m: { name: string }) => m.name === name);
    const outside = side("outside").pbrMetallicRoughness;
    expect(outside.metallicFactor).toBe(0);
    for (const [i, byte] of Buffer.from("c33938", "hex").entries()) {
      expect(outside.baseColorFactor[i]).toBeCloseTo(
        ((byte / 255 + 0.055) / 1.055) ** 2.4,
        5,
      );
    }
    expect(side("inside").extras.factory_sample).toBe("D");
  });
  it("七个样板采用逐款核对的褶数，缺口径的样板保留标准档", () => {
    for (const [row, count, level] of [
      [22, 45, "refined"],
      [79, 30, "standard"],
      [116, 18, "refined"],
      [117, 20, "refined"],
      [118, 24, "refined"],
      [119, 28, "refined"],
      [121, 36, "refined"],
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
  it("M61 051 白色纸托沿用 023 的外形，压平 11 厘米，口径只作示意", async () => {
    const liner = docs
      .find((d) => d.slug === "white-cupcake-liners")!
      .variants.find((v) => v.row === 50)!;
    expect(liner).toMatchObject({
      modelLevel: "refined",
      factoryModelApprovedOn: "2026-12-29",
      printable: true,
      printSide: "outside",
      grammageGsm: 38,
      pleatPlan: {
        count: 45,
        sourceKind: "factory-spec",
        hasSizeEvidence: true,
      },
      modelMm: { baseX: 50, baseY: 50, topX: 70, topY: 70, height: 30 },
    });
    expect(liner.listedMm).toEqual({ baseDiameter: 50, height: 30 });
    expect(catalogChoices([liner])).toEqual([liner]);
    const points = await readCatalogPositions(liner.url);
    const peaks = new Set(
      points
        .filter(([, y]) => Math.abs(y! - 30) < 0.0001)
        .map(([x, , z]) => Math.round((Math.atan2(z!, x!) * 180) / Math.PI)),
    );
    expect(peaks.size).toBe(45);
    const product = JSON.parse(
      readFileSync("src/content/products/white-cupcake-liners.json", "utf8"),
    );
    expect(product.customizable).toBe(true);
    expect(product.sizes[0]).toMatchObject({
      baseDiameterMm: 50,
      heightMm: 30,
    });
    expect(product.sizes[0]).not.toHaveProperty("topDiameterMm");
  });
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
  it.each([
    [12, 45, 25],
    [13, 60, 30],
  ] as const)(
    "半透明正方杯第 %i 行按杯底展示通过稿，软纸开口不当成实测",
    async (row, width, height) => {
      const { variants } = docs.find(
        (d) => d.slug === "translucent-square-liners",
      )!;
      const liner = variants.find((v) => v.row === row)!;
      expect(catalogChoices(variants)).toEqual(variants);
      expect(catalogChoices(variants, true)).toEqual(variants);
      expect(liner).not.toHaveProperty("modelReviewHold");
      expect(liner).toMatchObject({
        id: `${width}x${width}x${height}-mm`,
        factoryModelApprovedOn: "2026-12-24",
        modelLevel: "refined",
        pleatPlan: { count: 24, sourceKind: "factory-photo" },
        printable: false,
      });
      expect(liner.listedMm).toEqual({
        baseLength: width,
        baseWidth: width,
        height,
      });
      const points = await readCatalogPositions(liner.url);
      const base = points.filter((p) => Math.abs(p[1]!) < 0.01);
      for (const axis of [0, 2]) {
        const edges = base.map((p) => p[axis]!);
        expect(Math.max(...edges) - Math.min(...edges)).toBeCloseTo(width, 2);
      }
      expect(Math.max(...points.map((p) => p[1]!))).toBeCloseTo(height, 2);
    },
  );
  it("012 雪芳杯按实物做长圆底，长边平直，两头各 21 道褶", async () => {
    const { variants } = docs.find(
      (d) => d.slug === "translucent-chiffon-liners",
    )!;
    const cup = variants.find((v) => v.row === 10)!;
    expect(catalogChoices(variants)).toEqual([cup]);
    expect(cup).not.toHaveProperty("modelReviewHold");
    expect(cup).toMatchObject({
      factoryModelApprovedOn: "2026-12-24",
      modelLevel: "refined",
      pleatPlan: { count: 42, sourceKind: "factory-photo" },
      photoModel: { photo: "M78-10", count: 42, listedPlane: "base" },
      printable: false,
      listedMm: {
        baseLength: 100,
        baseWidth: 50,
        topLength: 117,
        topWidth: 65,
        height: 35,
      },
    });
  });
  it("065 磨堡杯用通过的黄色稿，开口示意值不写进实测尺寸", () => {
    const { variants } = docs.find(
      (d) => d.slug === "translucent-oblong-liners",
    )!;
    const cup = variants.find((v) => v.row === 11)!;
    expect(catalogChoices(variants)).toEqual([cup]);
    expect(cup).not.toHaveProperty("modelReviewHold");
    expect(cup).toMatchObject({
      factoryModelApprovedOn: "2026-12-24",
      modelLevel: "refined",
      pleatPlan: { count: 34, sourceKind: "photo-mirror" },
      printable: false,
    });
    expect(cup.listedMm).toEqual({ baseLength: 70, baseWidth: 35, height: 25 });
  });
  it.each([
    {
      row: 10,
      name: "012 雪芳杯",
      length: 117,
      width: 65,
      height: 35,
      crest: 32.18,
      valley: 31,
      countPerEnd: 21,
    },
    {
      row: 11,
      name: "065 磨堡杯",
      length: 82.143,
      width: 45.714,
      height: 25,
      crest: 22.43,
      valley: 21.67,
      countPerEnd: 17,
    },
  ])(
    "$name 两头各有 $countPerEnd 道褶，两条长边平直",
    async ({ row, length, width, height, crest, valley, countPerEnd }) => {
      const cup = sizes.find((v) => v.row === row)!;
      const points = await readCatalogPositions(cup.url);
      const rim = points.filter(([, y]) => y! > height - 1.1);
      // 按看样稿的开口找两头的圆心，逐一数凸起，同时检查两条直边。
      const offset = (length - width) / 2;
      for (const sign of [-1, 1]) {
        const end = rim
          .filter(([x]) => sign * x! >= offset - 0.01)
          .map(([x, , z]) => {
            const dx = Math.max(0, sign * x! - offset);
            return { angle: Math.atan2(z!, dx), radius: Math.hypot(dx, z!) };
          })
          .sort((a, b) => a.angle - b.angle);
        let peak = false;
        let count = 0;
        for (const { radius } of end) {
          if (!peak && radius > crest) {
            count++;
            peak = true;
          }
          if (radius < valley) peak = false;
        }
        expect(count).toBe(countPerEnd);
        // 065 的软纸长边略向里弯，模型的外沿最多收 0.62 毫米。
        // 把纸厚算在内，再逐点看相邻起伏，避免把整排褶子当成长边。
        const maxInset = row === 11 ? 0.66 : 0.5;
        const edge = rim
          .filter(([x, , z]) => Math.abs(x!) < offset && sign * z! > 0)
          .sort(([a], [b]) => a! - b!);
        expect(edge.length).toBeGreaterThan(0);
        for (const [i, point] of edge.entries()) {
          expect(Math.abs(point[2]!)).toBeGreaterThan(width / 2 - maxInset);
          if (i)
            expect(Math.abs(point[2]! - edge[i - 1]![2]!)).toBeLessThan(0.18);
        }
      }
    },
  );
  it("四个旧模型都已换好，临时停用的模型仅在核对时可看", () => {
    expect(sizes.filter((v) => v.modelReviewHold)).toEqual([]);
    const held = sizes
      .filter((v) => [10, 11, 12, 13].includes(v.row))
      .map((v) => ({ ...v, modelReviewHold: "等工厂核对" }));
    expect(held).toHaveLength(4);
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
        // 逐款通过的颜色要在这款的外壁色里，未指定时沿用第一色。
        product.colors.find(
          (c: { zh: string }) =>
            c.zh.includes("外壁") &&
            (!rec.variants[0]?.displayColor ||
              c.zh === rec.variants[0].displayColor.zh),
        ).swatch,
      );
      expect(rec.appearance.outsideMetallic).toBe(false);
    }
  });
});
