import { locales, tags } from "./src/i18n/locales";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import { configuredOrigin, permanentlyNoindex } from "./src/lib/seo";
import { site } from "./src/config/site";
import { localized404 } from "./scripts/static-404";
import { indexingIntegration } from "./scripts/indexing";
import { releaseIntegration } from "./scripts/release";
import { fileURLToPath } from "node:url";
import { checkSeo } from "./scripts/seo-check";
import { checkProductImages } from "./scripts/product-images";

const siteUrl = configuredOrigin(site.domain);

export default defineConfig({
  image: {
    remotePatterns: [
      { protocol: "https", hostname: "i.ytimg.com", pathname: "/vi/**" },
    ],
  },
  output: "static",
  i18n: {
    defaultLocale: "en",
    locales: [...locales],
    routing: { prefixDefaultLocale: false },
  },
  site: siteUrl,
  integrations: [
    ...(siteUrl && site.allowIndexing
      ? [
          sitemap({
            filter: (page) => !permanentlyNoindex(new URL(page).pathname),
            i18n: { defaultLocale: "en", locales: tags },
          }),
        ]
      : []),
    releaseIntegration(),
    indexingIntegration(site.allowIndexing, site.domain),
    localized404(),
    {
      name: "public-image-check",
      hooks: {
        "astro:build:start": () => {
          checkProductImages(fileURLToPath(new URL(".", import.meta.url)));
        },
        "astro:build:done": async ({ dir }) => {
          const { publicPlaceholderImages } = await checkSeo(
            fileURLToPath(dir),
          );
          if (publicPlaceholderImages.length)
            throw new Error(
              "公开页面引用了占位图：\n" + publicPlaceholderImages.join("\n"),
            );
        },
      },
    },
  ],
  vite: { plugins: [tailwindcss()], worker: { format: "es" } },
});
