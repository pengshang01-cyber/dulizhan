// REVIEW_URL targets an already built preview; REVIEW_OUTPUT can keep a local run separate.
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { URL } from "node:url";
import process from "node:process";
import console from "node:console";

const base = process.env.REVIEW_URL;
if (!base) throw new Error("请设置 REVIEW_URL 预览网址");
const output = process.env.REVIEW_OUTPUT || "docs/reviews/M32/preview";
const read = async (path) => JSON.parse(await readFile(path, "utf8"));
const audits = await read("data-import/m32-photo-review.json");
const cases = [];
for (const group of audits) {
  const row = group.specs.find((s) => s.passed)?.row;
  if (!row && group.group !== "08") continue;
  const catalog = await read(
    "data/product-specs/catalog/" + group.slug + ".json",
  );
  const variant = catalog.variants.find((v) => v.row === (row || 114));
  if (!variant) throw Error("找不到审核规格 " + group.slug);
  cases.push({ catalog, variant, withheld: !row });
}
if (!cases.some((c) => !c.withheld)) {
  const round = (
    await Promise.all(
      audits.map((g) => read("data/product-specs/catalog/" + g.slug + ".json")),
    )
  ).find((p) => p.variants.some((v) => v.modelLevel === "refined"));
  if (round)
    cases.unshift({
      catalog: round,
      variant: round.variants.find((v) => v.modelLevel === "refined"),
      withheld: false,
    });
}
await mkdir(output, { recursive: true });
const installedChrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const executablePath =
  process.env.CHROME_PATH ||
  (!existsSync(chromium.executablePath()) && existsSync(installedChrome)
    ? installedChrome
    : undefined);
const browser = await chromium.launch({
  headless: true,
  executablePath,
  args: [
    "--enable-webgl",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});
const results = [];
try {
  for (const { catalog, variant, withheld } of cases) {
    const path = "/zh/products/" + catalog.category + "/" + catalog.slug + "/";
    for (const [screen, width, height] of [
      ["desktop", 1440, 960],
      ["mobile", 375, 812],
    ]) {
      const page = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: 1,
        isMobile: screen === "mobile",
        hasTouch: screen === "mobile",
      });
      const models = [];
      page.on("request", (request) => {
        const name = new URL(request.url()).pathname;
        if (name.endsWith(".glb")) models.push(name);
      });
      const response = await page.goto(new URL(path, base).href, {
        waitUntil: "load",
        timeout: 60000,
      });
      if (!response?.ok())
        throw Error("产品页返回 " + response?.status() + " " + path);
      const viewer = page.locator("#catalog-models");
      await page.evaluate(() => globalThis.document.fonts.ready);
      if (withheld) {
        if (await viewer.isVisible())
          throw Error("普通访客看到了暂缓开放的模型 " + path);
      } else {
        await viewer.waitFor({ state: "visible" });
        await viewer.scrollIntoViewIfNeeded();
        await viewer.locator("[data-model-choices]").selectOption(variant.url);
      }
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            globalThis.requestAnimationFrame(() =>
              globalThis.requestAnimationFrame(resolve),
            ),
          ),
      );
      if (models.length) throw Error("点开前已经下载了模型 " + path);
      let bytes = 0;
      if (!withheld) {
        const modelResponse = page.waitForResponse(
          (r) => new URL(r.url()).pathname === variant.url,
          { timeout: 45000 },
        );
        await viewer.locator("[data-catalog-open]").click();
        const model = await modelResponse;
        if (!model.ok()) throw Error("模型返回 " + model.status());
        bytes = (await model.body()).byteLength;
        if (bytes > 1000000) throw Error("模型超过 1 MB " + variant.url);
        await viewer
          .locator("[data-catalog-canvas]")
          .waitFor({ state: "visible" });
        await page
          .locator('#catalog-models[data-catalog-state="ready"]')
          .waitFor({ timeout: 45000 });
        if (models.length !== 1 || models[0] !== variant.url)
          throw Error("实际加载了其他模型 " + path);
        await viewer.evaluate((el) =>
          el.scrollIntoView({ block: "center", behavior: "instant" }),
        );
      } else {
        await page
          .locator("h1")
          .evaluate((el) =>
            el.scrollIntoView({ block: "start", behavior: "instant" }),
          );
      }
      const overflow = await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth -
          globalThis.innerWidth,
      );
      if (overflow > 1) throw Error("页面比屏幕宽 " + path);
      await page.screenshot({
        path: join(output, catalog.slug + "-" + screen + ".jpg"),
        type: "jpeg",
        quality: 85,
        animations: "disabled",
      });
      results.push({
        path,
        screen,
        width,
        frame: withheld ? "普通页面，粗模已隐藏" : "点击后显示模型",
        row: variant.row,
        model: withheld ? null : variant.url,
        beforeClick: 0,
        afterClick: models.length,
        bytes,
      });
      await page.close();
      console.log(variant.row, screen, withheld ? "隐藏" : bytes + " B");
    }
  }
  const review = await browser.newPage({
    viewport: { width: 375, height: 812 },
  });
  const reviewResponse = await review.goto(
    new URL("/factory-models/m32/", base).href,
    { waitUntil: "load", timeout: 60000 },
  );
  const expected = audits.reduce((sum, group) => sum + group.specs.length, 0);
  const cards = await review.locator('article[id^="r"]').count();
  if (!reviewResponse?.ok() || expected !== 36 || cards !== expected)
    throw Error("审核页没有完整列出 36 个规格：" + cards);
  await review.close();
  await writeFile(
    join(output, "checks.json"),
    JSON.stringify({ base, cards, results }, null, 2) + "\n",
  );
} finally {
  await browser.close();
}
