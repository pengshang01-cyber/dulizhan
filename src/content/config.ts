import { blogFields } from "../lib/blog-schema";
import { readdirSync } from "node:fs";
import { defineCollection, type ImageFunction } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";
import {
  contentId,
  localizedText,
  optionalLocalizedText,
  optionalLocalizedValue,
  paperWeight,
  requiredText,
} from "../lib/content-fields";
import {
  colorFields,
  listedSizes,
  productSizeFields,
} from "../lib/product-size-fields";

// 校验来源与分类 collection 相同；新增分类文件自动进入允许集合。
const categoryIds = new Set(
  readdirSync(new URL("./categories/", import.meta.url))
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.slice(0, -5)),
);
const categoryId = z
  .string()
  .transform((value) => value.replace(/\.json$/, ""))
  .pipe(contentId)
  .refine((id) => categoryIds.has(id), "分类必须引用已有的分类 JSON 文件");
const gallerySchema = (image: ImageFunction) =>
  z
    .object({
      heading: localizedText.optional(),
      printable: z.boolean().default(false),
      styles: z
        .array(
          z.object({
            name: z.object({ en: requiredText, zh: requiredText }),
            image: image(),
            pantone: z.string().trim().nullish(),
          }),
        )
        .default([]),
    })
    .nullish();
const categories = defineCollection({
  loader: glob({ pattern: "*.json", base: "./src/content/categories" }),
  schema: ({ image }) =>
    z.object({
      label: localizedText,
      summary: localizedText,
      image: image(),
      imageAlt: optionalLocalizedText,
      styleGallery: gallerySchema(image),
      order: z.number().int(),
      showOnHome: z.boolean(),
      bakingAdvice: z
        .object({
          text: localizedText,
          products: z.array(contentId).min(1),
        })
        .nullish(),
    }),
});
const products = defineCollection({
  loader: glob({ pattern: "*.json", base: "./src/content/products" }),
  schema: ({ image }) => {
    const fields = z.object({
      sku: requiredText,
      slug: contentId,
      category: categoryId,
      title: localizedText,
      badge: optionalLocalizedText,
      summary: localizedText,
      buyerPoints: z.array(localizedText).optional(),
      photoFirst: z.boolean().optional(),
      matchingLid: z.preprocess(
        (value) => (value === "" ? undefined : value),
        z
          .string()
          .transform((value) => value.replace(/\.json$/, ""))
          .pipe(contentId)
          .nullish(),
      ),
      images: z
        .array(
          z.union([
            z.object({
              image: image(),
              alt: optionalLocalizedText,
              viewId: z.preprocess(
                (value) => (value === "" || value == null ? undefined : value),
                contentId.optional(),
              ),
              patternExample: z.boolean().nullish(),
              lidView: z.enum(["without-lid", "with-lid"]).nullish(),
              sizeComparison: z.boolean().nullish(),
              technicalDrawing: z.boolean().nullish(),
              scene: z.preprocess(
                (value) => (value === "" || value === null ? undefined : value),
                z.enum(["closeup", "display"]).optional(),
              ),
            }),
            image().transform((image) => ({
              image,
              alt: undefined,
              viewId: undefined,
              patternExample: undefined,
              lidView: undefined,
              sizeComparison: undefined,
              technicalDrawing: undefined,
              scene: undefined,
            })),
          ]),
        )
        .min(1)
        .refine(
          ([cover]) =>
            !cover?.scene &&
            !cover?.sizeComparison &&
            !cover?.technicalDrawing &&
            cover?.lidView !== "with-lid",
          {
            path: [0, "image"],
            message: "成品展示图、尺寸对比图、三视图和带盖效果只能作为辅图",
          },
        )
        .refine(
          (images) =>
            images.every(
              (item) =>
                [
                  item.patternExample,
                  item.scene,
                  item.sizeComparison,
                  item.technicalDrawing,
                ].filter(Boolean).length <= 1,
            ),
          {
            message:
              "一张图只能选花色示例、尺寸对比、三视图或成品展示中的一种用途",
          },
        )
        .refine(
          (images) => {
            const scenes = images.flatMap(({ scene }) =>
              scene ? [scene] : [],
            );
            return new Set(scenes).size === scenes.length;
          },
          { message: "使用中特写和商业陈列各最多一张" },
        ),
      styleGallery: gallerySchema(image),
      material: localizedText,
      gsm: paperWeight.nullish(),
      paperOptions: z
        .array(z.object({ material: localizedText, gsm: paperWeight }))
        .optional(),
      showRoughModel: z.boolean().default(false),
      sizes: z.array(productSizeFields).min(1),
      colors: z.array(colorFields).default([]),
      moreColorsOnRequest: z.boolean().optional(),
      patterns: z.array(localizedText).default([]),
      customizable: z.preprocess(
        (value) =>
          value === "true" ? true : value === "false" ? false : value,
        z.union([z.boolean(), z.string().regex(/^TODO_.+/)]),
      ),
      moq: optionalLocalizedValue,
      packaging: optionalLocalizedText,
      cartonSpec: optionalLocalizedText,
      leadTime: optionalLocalizedText,
      faqs: z
        .array(z.object({ q: localizedText, a: localizedText }))
        .default([]),
      seoTitle: optionalLocalizedText,
      seoDescription: optionalLocalizedText,
      customOptions: optionalLocalizedText,
      packagingDetails: optionalLocalizedText,
      applications: optionalLocalizedText,
      draft: z.boolean().default(false),
      featured: z.boolean(),
      order: z.number().int(),
    });
    return fields.transform((data) => ({
      ...data,
      ...listedSizes(data.sizes),
    }));
  },
});
const blog = defineCollection({
  loader: glob({ pattern: "*.json", base: "./src/content/blog" }),
  schema: ({ image }) =>
    blogFields
      .extend({ cover: image() })
      .refine((data) => !data.updated || data.updated >= data.date, {
        message: "更新日期不能早于发布日期",
        path: ["updated"],
      }),
});
export const collections = { categories, products, blog };
