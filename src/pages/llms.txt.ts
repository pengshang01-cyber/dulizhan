import type { APIRoute } from "astro";
import { navigation, site } from "../config/site";
import { names, locales } from "../i18n/locales";
import { localePath } from "../i18n/routing";
import { getBlogPosts } from "../lib/blog";
import { blogHref } from "../lib/blog-rules";
import { companyFigures } from "../lib/company";
import { currentCertificates } from "../lib/factory-documents";
import { factoryVideo } from "../lib/factory-video";
import { socialAccounts } from "../lib/social-links";
import { localized, traditionalText, t } from "../i18n/utils";
import {
  getProducts,
  getVisibleCategories,
  productHref,
} from "../lib/products";
import { technicalSpec } from "../lib/product-technical";
import { confirmedText, configuredOrigin } from "../lib/seo";

function inline(text: string) {
  return text.replace(/\s+/g, " ").replace(/[\\[\]`*_<>]/g, "\\$&");
}

function factText(value: unknown) {
  const fact = confirmedText(value);
  if (
    fact &&
    !/please (?:inquire|contact us)|contact us for details|on request|请询价/i.test(
      fact,
    )
  )
    return inline(fact);
}

export const GET: APIRoute = async () => {
  const origin = configuredOrigin(site.domain);
  const reference = (label: string, path: string) =>
    `[${inline(label)}](${origin ? new URL(path, origin).href : path})`;
  const link = (label: string, path: string) => "- " + reference(label, path);
  const name =
    confirmedText(localized(site.companyName, "en")) ??
    confirmedText(localized(site.shortName, "en")) ??
    t("llms.title", "en");
  const categories = await getVisibleCategories();
  const { founded, employees, machines } = companyFigures(site);
  const contacts = [
    ["site.email", site.email],
    ["site.phone", site.phone],
    ["site.whatsapp", site.whatsappNumber],
    ["contact.wechat", site.wechatId],
    ["contact.address", localized(site.factoryAddress, "en")],
  ].flatMap(([key, value]) => {
    const contact = factText(value);
    return contact ? [`- ${t(key, "en")}: ${contact}`] : [];
  });
  const facts = [
    ["Brand", site.shortName.en],
    ["Founded", founded],
    [
      "Main products",
      categories
        .map((c) => confirmedText(c.label.en))
        .filter(Boolean)
        .join(", "),
    ],
    ["Customers", site.customerTypes],
    ["Employees", employees && "At least " + employees],
    ["Machines", machines && "At least " + machines],
    ["Custom printing", site.customPrinting],
    ["Lead time", site.productionLeadTime.en],
    ["Samples", site.sampleCost.en],
    ["Payment", site.paymentTerms.en],
    ["Trade terms", site.quotationTerms?.en],
  ].flatMap(([label, value]) => {
    const fact = factText(value);
    return fact ? ["- " + label + ": " + fact] : [];
  });
  const profiles = socialAccounts(site).flatMap(({ platform, href, alias }) => {
    const label = t("site.social." + platform, "en");
    return [
      link(label, href),
      ...(alias ? [link(label + " (channel URL)", alias)] : []),
    ];
  });
  const tour = factoryVideo(site.youtubeVideoId);
  if (tour)
    profiles.push(
      link(tour.details?.name ?? t("video.playerTitle", "en"), tour.url),
    );
  const articles = (await getBlogPosts("en")).map(
    ({ id, data }) =>
      link(data.title.en, blogHref(id, "en")) +
      (data.bodyZh?.trim()
        ? " · " + reference(data.title.zh || "中文", blogHref(id, "zh"))
        : "") +
      (data.bodyHant?.trim()
        ? " · " +
          reference(
            traditionalText(data.title.zh || "繁體中文"),
            blogHref(id, "zh-hant"),
          )
        : ""),
  );
  const certificates = currentCertificates(site.certificates).map((doc) =>
    [
      "- " + doc.name.en,
      doc.code,
      doc.number,
      doc.issuer?.en,
      doc.scope.en,
      doc.validFrom && "Valid from " + doc.validFrom,
      "Expires " + doc.validUntil,
    ]
      .map(factText)
      .filter(Boolean)
      .join(" · "),
  );
  const reports = site.certificates
    .filter((doc) => doc.kind === "report")
    .map((doc) =>
      [
        "- " + doc.name.en,
        doc.number,
        doc.issuer.en,
        doc.reportDate,
        "Sample submitted: " + doc.sample.en,
        "Result: " + doc.result.en,
        doc.basis?.en,
      ]
        .map(factText)
        .filter(Boolean)
        .join(" · "),
    );
  const products = await getProducts();
  const bowls = products.find(
    ({ data }) => data.slug === "round-paper-bowls",
  )?.data;
  const technicalLinks = products.flatMap(({ data }) => {
    const spec = technicalSpec(data.slug);
    const title = confirmedText(localized(data.title, "en"));
    return spec && title
      ? [link(title, "/data/product-specs/" + spec.slug + ".json")]
      : [];
  });
  const lines = [
    `# ${inline(name)}`,
    "",
    `> ${t("llms.summary", "en")}`,
    "",
    "## Company facts",
    "",
    ...facts,
    ...contacts,
    "",
    `## ${t("llms.pages", "en")}`,
    "",
    ...navigation.map(({ key, href }) => link(t(key, "en"), href)),
    link(t("nav.faq", "en"), "/faq/"),
    link(t("documents.title", "en"), "/about/#certificates"),
    ...(certificates.length
      ? ["", "## " + t("documents.certificates", "en"), "", ...certificates]
      : []),
    ...(reports.length
      ? [
          "",
          "## " + t("documents.reports", "en"),
          "",
          t("documents.disclaimer", "en"),
          "",
          ...reports,
        ]
      : []),
    "",
    "## Articles",
    "",
    ...articles,
    "",
    "## Languages",
    "",
    ...locales.map((code) => link(names[code], localePath("/", code))),
    ...(profiles.length
      ? ["", "## Official social accounts", "", ...profiles]
      : []),
    ...(categories.length
      ? [
          "",
          `## ${t("nav.categories", "en")}`,
          "",
          ...categories.map(({ id, label }) =>
            link(
              confirmedText(localized(label, "en")) ?? id,
              `/products/${id}/`,
            ),
          ),
        ]
      : []),
    ...(bowls && bowls.material?.en && bowls.gsm
      ? [
          "",
          "## " + inline(bowls.title.en),
          "",
          link(bowls.title.en, productHref(bowls)) +
            " · " +
            bowls.sizes.map((size) => inline(size.name.en)).join(", ") +
            " · " +
            inline(bowls.material.en) +
            " · " +
            bowls.gsm +
            " g/m²",
          ...(typeof bowls.moq?.en === "string" ? [inline(bowls.moq.en)] : []),
        ]
      : []),
    ...(technicalLinks.length
      ? [
          "",
          `## ${t("technical.dataLinks", "en")}`,
          "",
          t("technical.dataDescription", "en"),
          "",
          ...technicalLinks,
        ]
      : []),
  ];
  return new Response(lines.join("\n") + "\n", {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
