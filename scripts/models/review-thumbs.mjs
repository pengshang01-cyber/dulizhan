import { build } from "esbuild";
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, join, sep } from "node:path";
import process from "node:process";
import { URL } from "node:url";
const work = resolve("data-import/local/series"),
  thumbs = join(work, "thumbs");
await mkdir(thumbs, { recursive: true });
const records = JSON.parse(
  await readFile(join(work, "m31-index.json"), "utf8"),
);
const result = await build({
  entryPoints: ["scripts/models/review-studio.ts"],
  bundle: true,
  format: "iife",
  globalName: "FactoryStudio",
  minify: true,
  legalComments: "inline",
  write: false,
});
const studio = result.outputFiles[0].contents;
await writeFile(join(work, "review-studio.txt"), studio);
const html =
  '<!doctype html><meta charset=utf-8><style>*{margin:0}canvas{width:220px;height:160px;display:block}</style><canvas></canvas><script src="/viewer.js"></script>';
const server = createServer(async (req, res) => {
  try {
    if (req.url === "/viewer.js") {
      res.setHeader("Content-Type", "text/javascript");
      res.end(studio);
      return;
    }
    if (req.url === "/") {
      res.setHeader("Content-Type", "text/html");
      res.end(html);
      return;
    }
    const root = resolve("public/models"),
      file = resolve(
        "public",
        "." + new URL(req.url, "http://localhost").pathname,
      );
    if (!file.startsWith(root + sep)) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader("Content-Type", "model/gltf-binary");
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    args: [
      "--enable-webgl",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
    ],
  });
  const tab = await browser.newPage({
    viewport: { width: 220, height: 160 },
    deviceScaleFactor: 1,
  });
  await tab.goto("http://127.0.0.1:" + server.address().port + "/");
  for (const rec of records) {
    for (const v of rec.variants) {
      await tab.evaluate(async (u) => {
        await globalThis.FactoryStudio.view(
          globalThis.document.querySelector("canvas"),
          u,
        );
      }, v.url);
      await tab.locator("canvas").screenshot({
        path: join(thumbs, v.row + ".jpg"),
        type: "jpeg",
        quality: 83,
      });
    }
    process.stdout.write(rec.slug + "\n");
  }
} finally {
  await browser?.close();
  server.close();
}
