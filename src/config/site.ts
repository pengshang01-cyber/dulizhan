import { confirmedText } from "../lib/placeholders";
import { z } from "astro/zod";
import rawSite from "../data/site.json";
import {
  contentId,
  localizedText,
  optionalLocalizedText,
  requiredText,
  optionalMeasurement,
} from "../lib/content-fields";
export { localized } from "../i18n/utils";

export type SocialPlatform =
  "youtube" | "tiktok" | "instagram" | "facebook" | "pinterest" | "linkedin";

const optionalImagePath = z.preprocess(
  (value) => value ?? "",
  z
    .string()
    .refine(
      (value) =>
        !value ||
        /^TODO_.+/.test(value) ||
        /^\.\.\/assets\/images\/site\/[a-zA-Z0-9_/-]+\.(png|jpe?g|webp|avif)$/i.test(
          value,
        ),
      "图片必须来自网站资料媒体目录",
    ),
);
// Pages CMS 保存时会省略空字符串、空数组和空对象；读取时恢复可选项。
const optionalString = z.string().default("");
const mediaEntries = z.preprocess(
  (value) => value ?? [],
  z.array(
    z.object({
      image: optionalImagePath.refine(
        (value) => Boolean(confirmedText(value)),
        "图库条目必须上传图片",
      ),
      caption: localizedText,
    }),
  ),
);

const documentText = localizedText.extend({ zh: requiredText });
const documentFields = {
  id: contentId,
  name: documentText,
  number: requiredText,
  imagePath: z
    .string()
    .regex(/^\.\.\/assets\/images\/site\/credentials\/doc-[a-z0-9-]+\.webp$/),
};
const factoryDocument = z.discriminatedUnion("kind", [
  z.object({
    ...documentFields,
    kind: z.literal("certificate"),
    issuer: optionalLocalizedText,
    scope: documentText,
    code: requiredText.optional(),
    validFrom: z.iso.date().optional(),
    validUntil: z.iso.date(),
  }),
  z.object({
    ...documentFields,
    kind: z.literal("report"),
    issuer: documentText,
    sample: documentText,
    reportDate: z.iso.date(),
    result: documentText,
    basis: optionalLocalizedText,
  }),
]);

export const siteSchema = z.object({
  companyName: localizedText,
  shortName: localizedText,
  tagline: localizedText,
  topBarItems: z.array(localizedText).default([]),
  domain: optionalString,
  allowIndexing: z.boolean().default(false),
  logo: optionalImagePath,
  ogImage: optionalImagePath,
  homeHeroImage: optionalImagePath,
  homeHeroMobileImage: optionalImagePath,
  homeHeroAlt: optionalLocalizedText,
  aboutGallery: mediaEntries,
  factoryProfile: z.preprocess(
    (value) => value ?? {},
    z.object({
      areaSqM: optionalMeasurement,
      employeeCount: optionalMeasurement,
      productionLineCount: optionalMeasurement,
      exportRegions: z.array(localizedText).default([]),
      qualityControl: optionalLocalizedText,
      tradeShowPhotos: mediaEntries,
      clientLogos: mediaEntries,
    }),
  ),
  factoryVideoPoster: optionalImagePath,
  email: optionalString,
  phone: optionalString,
  whatsappNumber: optionalString,
  whatsappPrefillMessage: localizedText,
  factoryAddress: localizedText,
  stockMoq: localizedText,
  customMoq: localizedText,
  sampleLeadTime: localizedText,
  replyTime: localizedText,
  productionLeadTime: localizedText,
  sampleCost: localizedText,
  paymentTerms: localizedText,
  quotationTerms: optionalLocalizedText,
  shippingMethods: localizedText,
  stats: z
    .array(
      z.object({
        value: z.union([z.string(), z.number()]),
        valueZh: z.string().optional(),
        id: z.string().optional(),
        label: localizedText,
      }),
    )
    .default([]),
  customerTypes: optionalString,
  customPrinting: optionalString,
  youtubeChannelUrl: optionalString,
  youtubeVideoId: optionalString,
  certificates: z
    .array(factoryDocument)
    .superRefine((documents, ctx) => {
      const ids = new Set<string>();
      documents.forEach((doc, index) => {
        if (
          ids.has(doc.id) ||
          !doc.imagePath.endsWith("/doc-" + doc.id + ".webp")
        ) {
          ctx.addIssue({
            code: "custom",
            path: [index],
            message: "资料编号必须唯一并与首页图文件名一致",
          });
        }
        ids.add(doc.id);
        if (
          doc.kind === "certificate" &&
          doc.validFrom &&
          doc.validFrom >= doc.validUntil
        ) {
          ctx.addIssue({
            code: "custom",
            path: [index],
            message: "有效期开始日必须早于到期日",
          });
        }
      });
    })
    .default([]),
  socialLinks: z.preprocess(
    (value) => value ?? {},
    z.object({
      youtube: optionalString,
      tiktok: optionalString,
      instagram: optionalString,
      facebook: optionalString,
      pinterest: optionalString,
      linkedin: optionalString,
    }),
  ),
  wechatId: optionalString,
  wechatQr: optionalImagePath,
});

export type SiteConfig = z.infer<typeof siteSchema>;
export type SiteStat = SiteConfig["stats"][number];
export const site: SiteConfig = siteSchema.parse(rawSite);

export { isTodo, display } from "../lib/placeholders";

export function getWhatsAppHref(number: string, message?: string) {
  const digits = confirmedText(number)?.replace(/\D/g, "");
  if (!digits) return undefined;
  const confirmedMessage = confirmedText(message);
  const text = confirmedMessage
    ? `?text=${encodeURIComponent(confirmedMessage)}`
    : "";
  return `https://wa.me/${digits}${text}`;
}

export const navigation = [
  { key: "nav.products", href: "/products/" },
  { key: "nav.solutions", href: "/solutions/" },
  { key: "nav.custom", href: "/custom/" },
  { key: "nav.about", href: "/about/" },
  { key: "nav.blog", href: "/blog/" },
  { key: "nav.contact", href: "/contact/" },
] as const;
