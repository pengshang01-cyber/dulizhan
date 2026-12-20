import { locales } from "../src/i18n/locales";
import { rename, rmdir } from "node:fs/promises";
import type { AstroIntegration } from "astro";

// Astro 只将根 /404 特判为单文件；Workers 的就近回退需要每种语言目录下的 404.html。
export function localized404(): AstroIntegration {
  return {
    name: "localized-static-404",
    hooks: {
      "astro:build:done": async ({ dir }) => {
        for (const code of locales) {
          if (code === "en") continue;
          await rename(
            new URL(code + "/404/index.html", dir),
            new URL(code + "/404.html", dir),
          );
          await rmdir(new URL(code + "/404/", dir));
        }
      },
    },
  };
}
