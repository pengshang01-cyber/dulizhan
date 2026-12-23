import { createHash } from "node:crypto";
import {
  readFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkProductImages } from "./product-images";

describe("产品图发布检查", () => {
  let root: string;
  const approved = "../../assets/images/products/cup.webp";
  const unreviewed = "../../assets/images/products/another.webp";
  const writeProduct = (data: object) =>
    writeFileSync(
      join(root, "src/content/products/cup.json"),
      JSON.stringify(data),
    );

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "product-photos-"));
    for (const folder of [
      "data-import",
      "src/content/products",
      "src/assets/images/products",
    ])
      mkdirSync(join(root, folder), { recursive: true });
    const path = "src/assets/images/products/cup.webp";
    const hash = createHash("sha256").update("处理图").digest("hex");
    writeFileSync(join(root, path), "处理图");
    writeFileSync(
      join(root, "src/assets/images/products/another.webp"),
      "原片",
    );
    writeFileSync(
      join(root, "data-import/product-display.sha256"),
      hash + "  " + path + "\r\n",
    );
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("主图和款式集可以复用同一张处理图", () => {
    writeProduct({
      images: [approved],
      styleGallery: { styles: [{ image: approved }] },
    });
    expect(checkProductImages(root)).toBe(1);
  });
  it("同时列出主图、缩略图和款式集里未处理的文件", () => {
    writeProduct({
      images: [unreviewed, { image: unreviewed }],
      styleGallery: { styles: [{ image: unreviewed }] },
    });
    expect(() => checkProductImages(root)).toThrow(
      /cup.json · 主图.*another.webp.*\n.*图库第 2 张.*\n.*款式集第 1 张/,
    );
  });
  it("即使沿用已核对的文件名，换入原片也会被拦住", () => {
    writeProduct({ images: [{ image: approved }] });
    writeFileSync(join(root, "src/assets/images/products/cup.webp"), "原片");
    expect(() => checkProductImages(root)).toThrow("图片已被替换");
  });
  it("仅存草稿时允许留档，公开前重新核对", () => {
    writeProduct({ draft: true, images: [unreviewed] });
    expect(checkProductImages(root)).toBe(0);
    writeProduct({ draft: false, images: [unreviewed] });
    expect(() => checkProductImages(root)).toThrow("未核准展示");
  });
});

describe("商品图片的画框", () => {
  it("整张显示，缩略图也不先裁成方块，新闻和分类不放大裁边", () => {
    const source = (name: string) => readFileSync(join("src", name), "utf8");
    expect(source("styles/global.css")).toMatch(
      /img\[data-product-image\]\s*\{[^}]*object-fit:\s*contain/,
    );
    expect(source("styles/factory-pages.css")).not.toMatch(
      /(?:family-card|news-cover|news-grid)[^{}]*img\s*\{[^}]*(?:object-fit:\s*cover|scale\(1\.)/,
    );
    for (const file of [
      "ProductGallery",
      "ProductCard",
      "ProductModelGallery",
      "BlogCard",
      "pages/HomePage",
      "home/FamilyCards",
      "home/CategoryGrid",
      "pages/BlogArticlePage",
      "pages/CustomPage",
      "StyleTile",
    ]) {
      const images =
        source("components/" + file + ".astro").match(/<Image\s[^>]*?\/>/gs) ??
        [];
      expect(images.length, file).toBeGreaterThan(0);
      for (const image of images) {
        expect(image, file).toContain("data-product-image");
        expect(image, file).not.toMatch(/object-cover|fit="cover"/);
        if (image.includes("height=") && image.includes("width="))
          expect(image, file).toContain('fit="contain"');
      }
    }
  });
});
