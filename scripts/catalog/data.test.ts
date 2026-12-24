import { readFileSync, readdirSync } from "node:fs";
import { basename } from "node:path";
import { describe, expect, it } from "vitest";
import { catalogCover, loadCatalog, sizeLines } from "./data.ts";

describe("print catalogue", () => {
  it.each(["en", "zh"] as const)(
    "下架 082 后，长方形瓦楞纸盒在目录中仍保留两种在售规格 (%s)",
    (locale) => {
      const box = loadCatalog(locale)
        .categories.flatMap((category) => category.products)
        .find((product) => product.slug === "corrugated-cake-boxes");
      expect(box?.sizes.map((line) => line.split(" — ")[0])).toEqual([
        "150×65×50 mm",
        "175×75×50 mm",
      ]);
      expect(box?.sizes[0]).toContain(
        locale === "zh"
          ? "外沿长 × 宽 172 × 104 mm"
          : "Outer rim length × width 172 × 104 mm",
      );
      const hidden = {
        name: { en: "Off sale" },
        draft: true,
        hasLid: true,
        lid: { heightMm: 5 },
      };
      expect(sizeLines([hidden], locale)).toEqual([]);
      expect(sizeLines([{ ...hidden, draft: false }], locale)).toHaveLength(2);
    },
  );

  it.each(["en", "zh"] as const)(
    "includes each published product once and links to its own language (%s)",
    (locale) => {
      const catalog = loadCatalog(locale);
      const folder = new URL("../../src/content/products/", import.meta.url);
      const live = readdirSync(folder)
        .filter((f) => f.endsWith(".json"))
        .flatMap((file) => {
          const p = JSON.parse(readFileSync(new URL(file, folder), "utf8"));
          return p.draft ? [] : [p.slug as string];
        });
      const listed = catalog.categories.flatMap((c) => c.products);
      const sushi = listed.find((p) => p.slug === "paper-sushi-boxes");
      expect(sushi?.sizes).toHaveLength(8);
      expect(sushi?.sizes[0]).toContain(
        (locale === "zh" ? "外沿长 × 宽" : "Outer rim length × width") +
          " 140 × 80 mm",
      );
      expect(
        listed.some((p) => p.slug === "mini-rectangular-paper-boxes"),
      ).toBe(false);
      expect(listed.map((p) => p.slug).sort()).toEqual(live.sort());
      expect(catalog.categories.every((c) => c.products.length)).toBe(true);
      expect(JSON.stringify(catalog)).not.toMatch(/TODO_|\[TODO|placeholder/i);
      expect(new URL(catalog.contactUrl).pathname).toBe(
        locale === "en" ? "/contact/" : "/zh/contact/",
      );
      expect(new URL(catalog.contactUrl).hash).toBe("#quote");
      for (const c of catalog.categories)
        for (const p of c.products) {
          const source = JSON.parse(
            readFileSync(new URL(p.slug + ".json", folder), "utf8"),
          );
          const label = locale === "en" ? "Customizable" : "可定制";
          expect(p.customization === label).toBe(
            source.customizable === true || source.customizable === "true",
          );
          expect(new URL(p.href).pathname).toBe(
            `${locale === "zh" ? "/zh" : ""}/products/${c.id}/${p.slug}/`,
          );
        }
    },
  );

  it.each(["en", "zh"] as const)(
    "prints each factory-confirmed pudding and mushroom cup color once (%s)",
    (locale) => {
      const products = loadCatalog(locale).categories.flatMap(
        (category) => category.products,
      );
      const pudding = products.find(
        (product) => product.slug === "star-fluted-pudding-cups",
      );
      const mushroom = products.find(
        (product) => product.slug === "mushroom-baking-cups",
      );

      expect(pudding?.colors).toHaveLength(10);
      expect(new Set(pudding?.colors).size).toBe(10);
      expect(mushroom?.colors).toHaveLength(9);
      expect(new Set(mushroom?.colors).size).toBe(9);
      expect(pudding?.colors).toEqual(
        expect.arrayContaining(
          locale === "zh" ? ["黑色", "黄色"] : ["Black", "Yellow"],
        ),
      );
      expect(pudding?.colors).not.toContain(
        locale === "zh" ? "深棕色" : "Dark brown",
      );
      expect(pudding?.colors).not.toContain(
        locale === "zh" ? "黄绿色" : "Yellow-green",
      );
      expect(mushroom?.colors).toEqual(
        expect.arrayContaining(
          locale === "zh"
            ? ["棕色", "浅蓝绿色"]
            : ["Brown", "Light blue-green"],
        ),
      );
      expect(mushroom?.colors).not.toContain(locale === "zh" ? "蓝色" : "Blue");
    },
  );

  it("honours photo-first and uses the listed model poster when a primary photo isn't requested", () => {
    const product = {
      slug: "pet-coated-square-rolled-rim-cups",
      images: [
        "../../assets/images/products/greaseproof-cupcake-liners-01.webp",
      ],
    };
    expect(basename(catalogCover({ ...product, photoFirst: true }))).toBe(
      "greaseproof-cupcake-liners-01.webp",
    );
    expect(basename(catalogCover(product))).toBe("poster.webp");
    expect(() =>
      catalogCover({
        slug: "test",
        images: ["../../assets/../../data/site.json"],
      }),
    ).toThrow();
  });

  it("preserves measured variants, mixed roll units and separate lid dimensions, omitting unconfirmed text", () => {
    const lines = sizeLines(
      [
        {
          name: { en: "Roll", zh: "纸卷" },
          shape: "roll",
          width: "30",
          widthUnit: "cm",
          length: 5,
          lengthUnit: "m",
        },
        {
          name: { en: "Square", zh: "方杯" },
          shape: "rectangular",
          baseLengthMm: 65,
          baseWidthMm: 65,
          heightMm: 35,
          hasLid: true,
          lid: {
            shape: "rectangular",
            topLengthMm: 74,
            topWidthMm: 74,
            heightMm: 25,
          },
        },
        { name: { en: "TODO_SIZE" } },
      ],
      "zh",
    );
    expect(lines).toEqual([
      "纸卷 — 宽 30 cm · 长 5 m",
      "方杯 — 底 65 × 65 mm · 高 35 mm",
      "方杯 — 配套盖子 — 口 74 × 74 mm · 高 25 mm",
    ]);
  });
});
