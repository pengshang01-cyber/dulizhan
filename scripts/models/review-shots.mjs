import { chromium } from "playwright";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import console from "node:console";
const base = process.env.REVIEW_URL;
if (!base) throw Error("请填写预览地址 REVIEW_URL");
const out = process.env.REVIEW_OUTPUT ?? "docs/reviews/M31";
await mkdir(out, { recursive: true });
const products = JSON.parse(
  await readFile("data-import/local/series/m31-index.json", "utf8"),
);
const pleatsOnly = process.argv.includes("--pleats");
const families = pleatsOnly
    ? ["liner", "coated", "rolled"]
    : [...new Set(products.map((p) => p.family))].sort(),
  rows = [],
  evidence = [];
const browser = await chromium.launch({
  headless: true,
  args: [
    "--enable-webgl",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});
try {
  for (const fam of families) {
    const options = products
      .filter((p) => (pleatsOnly || p.family === fam) && p.published)
      .flatMap((p) =>
        p.variants
          .filter(
            (v) =>
              v.url.startsWith("/models/catalog/") &&
              (pleatsOnly
                ? v.pleatPlan?.group === fam && v.pleatPlan.hasSizeEvidence
                : true),
          )
          .map((v) => ({ p, v })),
      );
    options.sort(
      (a, b) =>
        (pleatsOnly
          ? Number([22, 79, 116].includes(b.v.row)) -
            Number([22, 79, 116].includes(a.v.row))
          : 0) ||
        (a.v.modelLevel === "rough") - (b.v.modelLevel === "rough") ||
        Boolean(b.v.dimensionsText) - Boolean(a.v.dimensionsText) ||
        a.v.row - b.v.row,
    );
    const { p, v } = options[0];
    const path = "/zh/products/" + p.category + "/" + p.slug + "/";
    for (const [mode, width, height] of [
      ["desktop", 1440, 960],
      ["mobile", 375, 812],
    ]) {
      const tab = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: 1,
        isMobile: mode === "mobile",
        hasTouch: mode === "mobile",
      });
      const assets = [];
      tab.on("request", (r) => {
        if (/\.glb(?:\?|$)/.test(r.url())) assets.push(r.url());
      });
      await tab.goto(
        base + path + (v.modelLevel === "rough" ? "?model-review=" + v.id : ""),
        { waitUntil: "domcontentloaded", timeout: 45000 },
      );
      const section = tab.locator("#catalog-models");
      await section.waitFor({ state: "visible", timeout: 16000 });
      await tab.locator("[data-model-choices]").selectOption(v.url);
      if (assets.length) throw Error("顾客点开前下载了模型 " + path);
      await section.locator("[data-catalog-open]").click();
      await tab
        .locator('[data-catalog-state="ready"]')
        .waitFor({ timeout: 45000 });
      if (assets.length !== 1 || !assets[0].endsWith(v.url))
        throw Error("载入的规格不对 " + path);
      await section.evaluate((s) =>
        s.scrollIntoView({ block: "center", behavior: "instant" }),
      );
      await tab.evaluate(() => globalThis.document.fonts.ready);
      const overflow = await tab.evaluate((viewportWidth) => {
        const select = globalThis.document.querySelector(
          "[data-model-choices]",
        );
        const card = globalThis.document.querySelector("#catalog-models");
        return (
          globalThis.document.documentElement.scrollWidth > viewportWidth + 1 ||
          select.getBoundingClientRect().right >
            card.getBoundingClientRect().right
        );
      }, width);
      if (overflow) throw Error("页面横向溢出 " + path);
      await tab.screenshot({
        path: join(out, fam + "-" + mode + ".jpg"),
        type: "jpeg",
        quality: 83,
        animations: "disabled",
      });
      evidence.push({
        family: fam,
        mode,
        model: v.url,
        status: "ready",
        beforeClick: 0,
        afterClick: assets.length,
      });
      await tab.close();
    }
    rows.push(
      "| " +
        p.familyName +
        " | " +
        p.product.zh +
        " · " +
        v.label.zh +
        " | " +
        {
          rough: "工厂查看粗模",
          standard: "公开标准模型",
          refined: "公开精修模型",
        }[v.modelLevel] +
        " | [桌面](" +
        fam +
        "-desktop.jpg) | [375px](" +
        fam +
        "-mobile.jpg) |",
    );
    console.log(fam);
  }
  const rough = products.find(
    (p) => p.published && p.variants.every((v) => v.modelLevel === "rough"),
  );
  const page = await browser.newPage();
  await page.goto(
    base + "/zh/products/" + rough.category + "/" + rough.slug + "/",
  );
  if (await page.locator("#catalog-models").isVisible())
    throw Error("普通访客看到了未开放的粗模");
  await page.goto(base + "/factory-models/#r2");
  await page.waitForFunction(() =>
    globalThis.document
      .querySelector("#message")
      ?.textContent?.startsWith("拖动"),
  );
  await page.keyboard.press("Escape");
  await writeFile(
    join(out, "screenshots.md"),
    "# 预览页截图\n\n桌面 1440px，手机 375px。每张均为页面真实打开所选规格后截取。\n\n| 家族 | 产品与规格 | 查看方式 | 桌面 | 手机 |\n| --- | --- | --- | --- | --- |\n" +
      rows.join("\n") +
      "\n",
  );
  await writeFile(
    "data-import/local/series/screenshot-evidence.json",
    JSON.stringify(evidence, null, 2),
  );
} finally {
  await browser.close();
}
