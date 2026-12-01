import sharp from "sharp";
import { strict as assert } from "node:assert";
import { join } from "node:path";
import { mkdir } from "node:fs/promises";
import type { Browser, Locator, Page } from "playwright";
import { openStudio } from "./customizer-review.ts";
import {
  samplePdf,
  sampleEps,
  oldAi,
  sampleWhite,
  fourColourLogo,
  cornerLogo,
} from "./artwork-samples.ts";
import { CUP, SQUARE, RECT } from "../src/lib/print-products.ts";
import { installTurnstileFixture } from "./inquiry-browser-fixture.ts";

async function painted(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );
}
async function choose(d: Locator, name: string, bytes: Buffer, type: string) {
  await d
    .locator('[data-file="logo"]')
    .setInputFiles({ name, buffer: bytes, mimeType: type });
  await d
    .locator('[data-name="logo"]')
    .filter({ hasText: name })
    .waitFor({ timeout: 40000 });
}
const paperSampleDir = ".astro/m201-paper";

async function saveCanvas(
  screen: Buffer,
  d: Locator,
  selector: string,
  name: string,
) {
  const bounds = (await d.locator(selector).boundingBox())!;
  await sharp(screen)
    .extract({
      left: Math.round(bounds.x),
      top: Math.round(bounds.y),
      width: Math.round(bounds.width),
      height: Math.round(bounds.height),
    })
    .png()
    .toFile(join(paperSampleDir, name + ".png"));
}

async function samplePaper(page: Page, d: Locator, key: string) {
  await mkdir(paperSampleDir, { recursive: true });
  const paper = d.locator('[data-key="basePaper"]');
  for (const stock of ["white", "natural"]) {
    await paper.selectOption(stock);
    for (const pose of ["front", "working"]) {
      await d
        .locator(pose === "front" ? '[data-pose="front"]' : "[data-reset]")
        .click();
      await painted(page);
      const screen = await page.screenshot();
      const prefix = key + "-" + stock + "-";
      await saveCanvas(screen, d, "[data-formed]", prefix + pose);
      if (pose === "working")
        await saveCanvas(screen, d, "[data-flat]", prefix + "flat");
    }
  }
  await paper.selectOption("white");
}

async function sampleFlatInks(d: Locator) {
  return d.evaluate((el) => {
    const sheet = JSON.parse((el as HTMLElement).dataset.sheet!);
    const flat = el.querySelector<HTMLCanvasElement>("[data-flat]")!;
    const ctx = flat.getContext("2d")!,
      scale = flat.width / (2 * sheet.radius + 10);
    const middle = sheet.corner?.wallY ?? (sheet.base + sheet.wall) / 2;
    return [
      [-8, -4],
      [8, -4],
      [-8, 4],
      [8, 4],
    ].map(([x, y]) => {
      const pixels = ctx.getImageData(
        Math.round(flat.width / 2 + x! * scale) - 2,
        Math.round(flat.height / 2 + (y! - middle) * scale) - 2,
        5,
        5,
      ).data;
      return [0, 1, 2].map(
        (c) =>
          Array.from({ length: 25 }, (_, i) => pixels[4 * i + c]!).sort(
            (a, b) => a - b,
          )[12]!,
      );
    });
  });
}
async function localMail(page: Page, origin: string, out: string) {
  // Run the actual Worker in-process. Only the two outbound service calls are replaced.
  assert(
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname),
  );
  const { createServer } = await import("vite");
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "error",
  });
  try {
    const { handleRequest } = await server.ssrLoadModule(
      "/src/worker/index.ts",
    );
    let message:
      | { html: string; attachments: { filename: string; content: string }[] }
      | undefined;
    await page.route(origin + "/api/inquiry", async (route) => {
      const req = route.request();
      const response: Response = await handleRequest(
        new Request(req.url(), {
          method: "POST",
          headers: req.headers(),
          body: new Uint8Array(req.postDataBuffer()!),
        }),
        {
          TURNSTILE_SECRET_KEY: "local-fixture",
          RESEND_API_KEY: "local-fixture",
          INQUIRY_TO_EMAIL: "factory@example.com",
          INQUIRY_FROM_EMAIL: "review@example.com",
        },
        {
          fetch: async (url: string, init: RequestInit) => {
            if (url === "https://api.resend.com/emails") {
              message = await new Response(init.body).json();
              return Response.json({ id: "local-review" });
            }
            assert.equal(
              url,
              "https://challenges.cloudflare.com/turnstile/v0/siteverify",
            );
            return Response.json({ success: true });
          },
        },
      );
      await route.fulfill({
        status: response.status,
        contentType: "application/json",
        body: await response.text(),
      });
    });
    await installTurnstileFixture(page);
    await page.goto(origin + "/zh/contact/?from=inquiry#quote");
    const form = page.locator("[data-inquiry-form]");
    await form.locator('[name="name"]').fill("本地测试");
    await form.locator('[name="email"]').fill("buyer@example.com");
    await form.locator('[name="country"]').selectOption("US");
    await form
      .locator('[name="message"]')
      .fill("测试方杯设计稿，请核对所选产品和杯壁上的单个 Logo。");
    await form.locator("button[type=submit]").scrollIntoViewIfNeeded();
    await form.locator("[data-test-turnstile]").waitFor();
    const sent = page.waitForResponse(
      (r) => r.url() === origin + "/api/inquiry",
    );
    await form.locator("button[type=submit]").click();
    const response = await sent;
    assert.equal(response.status(), 200);
    await page.waitForURL("**/zh/thank-you/");
    assert(message);
    const files = message.attachments;
    assert(files.some((f) => f.filename.endsWith(".pdf")));
    assert(files.some((f) => f.filename.endsWith("-artwork.png")));
    const params = files.find((f) => f.filename.endsWith("-design.json"))!;
    const d = JSON.parse(Buffer.from(params.content, "base64").toString());
    assert.equal(d.product, SQUARE);
    assert.equal(d.page, 2);
    assert(d.renderDpi >= 300);
    assert(d.whiteInk);
    const preview = files.find((f) => f.filename.endsWith("-artwork.png"))!;
    const png = sharp(Buffer.from(preview.content, "base64"));
    const stats = await png.stats();
    assert.equal(stats.channels[3]?.min, 0, "PDF 保留透明底");
    assert.equal(stats.channels[3]?.max, 255);
    const meta = await png.metadata();
    assert(meta.width >= Math.ceil((40 * 300) / 25.4));
    assert(meta.width / meta.height > 1.8, "已裁去纸面留白");
    const view = page;
    await view.setContent(message.html);
    const heading = view.locator("table").first();
    assert.equal(
      await heading
        .getByRole("row")
        .filter({ hasText: "产品类别" })
        .locator("td")
        .nth(1)
        .innerText(),
      "卷口杯",
    );
    assert.equal(
      await heading
        .getByRole("row")
        .filter({ hasText: "所选产品" })
        .locator("a")
        .innerText(),
      "PET 淋膜正方形卷口杯",
    );
    const table = view.locator("table").last();
    assert.equal(
      await table
        .locator("tr")
        .filter({ hasText: "原纸" })
        .locator("td")
        .innerText(),
      "本色原纸",
    );
    const rowNames = await table.locator("th").allTextContents();
    assert(
      !rowNames.some((name) =>
        ["底色", "斜向角度", "数量", "间距"].includes(name),
      ),
    );
    await view.evaluate(
      (names) => {
        const wrapper = document.createElement("section"),
          h = document.createElement("h2");
        h.textContent = "本地测试邮件 · 附件";
        wrapper.append(h);
        const list = document.createElement("ul");
        for (const name of names) {
          const li = document.createElement("li");
          li.textContent = name;
          list.append(li);
        }
        wrapper.append(list);
        document.body.append(wrapper);
        document.body.style.maxWidth = "900px";
        document.body.style.margin = "20px auto";
      },
      files.map((f) => f.filename),
    );
    await view.screenshot({
      path: join(out, "test-email.png"),
      fullPage: true,
    });
    console.log(
      "本地 Worker 测试邮件：HTTP 200，" +
        files.length +
        " 个附件，所选第 " +
        d.page +
        " 页，" +
        d.renderDpi +
        " dpi。",
    );
  } finally {
    await server.close();
  }
}
export async function capturePaperReview(
  browser: Browser,
  origin: string,
  out: string,
) {
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(
    new URL(origin).hostname,
  );
  for (const mobile of [false, true])
    for (const [key, slug] of [
      ["round", CUP],
      ["square", SQUARE],
      ["rectangle", RECT],
    ] as const) {
      const page = await browser.newPage({
        viewport: mobile
          ? { width: 375, height: 812 }
          : { width: 1440, height: 900 },
        isMobile: mobile,
        hasTouch: mobile,
        acceptDownloads: true,
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => {
        if (!/turnstile|challenge-platform/i.test(e.message))
          errors.push(e.message);
      });
      const requests: string[] = [];
      page.on("request", (r) => requests.push(r.url()));
      try {
        if (local) await installTurnstileFixture(page);
        const d = await openStudio(page, origin, mobile ? "zh" : "en", slug);
        if (!mobile) await samplePaper(page, d, key);
        assert(!requests.some((u) => /pdf\.worker|artwork-support/.test(u)));
        const suffix = mobile ? "mobile" : "desktop",
          paper = d.locator('[data-key="basePaper"]'),
          ink = d.locator('[data-key="whiteInk"]');
        const shot = async (name: string, selector?: string) => {
          if (selector) await d.locator(selector).scrollIntoViewIfNeeded();
          else
            await d.evaluate((el) => {
              el.scrollTop = 0;
              el.querySelector(".controls")!.scrollTop = 0;
            });
          await painted(page);
          assert(
            await d.evaluate((el) => el.scrollWidth <= innerWidth + 1),
            "375 px overflow",
          );
          const screen = await page.screenshot({
            path: join(out, name + "-" + suffix + ".png"),
            animations: "disabled",
          });
          if (
            !mobile &&
            /^(round|square)-(white-colour|natural-off|natural-on)$/.test(name)
          ) {
            await saveCanvas(screen, d, "[data-formed]", name + "-ink");
            await saveCanvas(screen, d, "[data-flat]", name + "-art");
          }
        };
        const fourColour = slug !== RECT;
        if (fourColour) {
          await choose(d, "four-petals.svg", fourColourLogo, "image/svg+xml");
          await d.locator('[data-key="widthMm"]').fill("36");
          await d.locator('[data-key="widthMm"]').press("Tab");
        } else
          await choose(d, "colour.pdf", samplePdf("vector"), "application/pdf");
        await d.locator("[data-count]").filter({ hasText: /\d/ }).waitFor();
        assert(!(await ink.isVisible()));
        await shot(key + "-white-colour");
        const whites = fourColour ? await sampleFlatInks(d) : [];
        if (!fourColour)
          await choose(d, "white-mark.svg", sampleWhite, "image/svg+xml");
        await paper.selectOption("natural");
        await d
          .locator("[data-alerts]")
          .filter({ hasText: /Light artwork|白色或浅色/ })
          .waitFor();
        const before = await d
          .locator("[data-flat]")
          .evaluate((c) => (c as HTMLCanvasElement).toDataURL());
        await shot(key + "-natural-off");
        const off = fourColour ? await sampleFlatInks(d) : [];
        await ink.check();
        await painted(page);
        assert.notEqual(
          await d
            .locator("[data-flat]")
            .evaluate((c) => (c as HTMLCanvasElement).toDataURL()),
          before,
        );
        await shot(key + "-natural-on");
        if (fourColour) {
          const on = await sampleFlatInks(d);
          const distance = (a: number[], b: number[]) =>
            Math.hypot(...a.map((v, i) => v - b[i]!));
          for (const [i, reference] of whites.entries()) {
            assert(
              distance(on[i]!, reference) < distance(off[i]!, reference),
              "开白墨后四块颜色都更接近白纸上的同一块墨",
            );
          }
          console.log(
            key,
            suffix,
            "四色取样（红蓝黄白）",
            JSON.stringify({ white: whites, off, on }),
          );
        }
        if (slug !== CUP)
          assert.equal(await d.locator('[data-key="compensate"]').count(), 0);
        if (slug === SQUARE) {
          await d.locator("[data-lid]").selectOption("closed");
          await shot("square-lid");
          await d.locator("[data-lid]").selectOption("hidden");
          await paper.selectOption("white");
          await choose(d, "sprig.svg", cornerLogo, "image/svg+xml");
          await d.locator('[data-key="layout"]').selectOption("free");
          // 30 mm 的枝形标记位于右前角；中心红线沿着该角中间一折，叶片向两侧伸出。
          for (const [field, val] of Object.entries({
            widthMm: 30,
            offsetXmm: 41.9,
            offsetYmm: -39.75,
            rotationDeg: -42.2,
          })) {
            const input = d.locator('[data-key="' + field + '"]');
            await input.fill(String(val));
            await input.press("Tab");
          }
          const alert = d
            .locator("[data-alerts] li")
            .filter({ hasText: /corner will|转角会被/ });
          await alert.waitFor();
          await d.locator("[data-reset]").click();
          const cup = d.locator("[data-formed]");
          for (let i = 0; i < 3; ++i) await cup.press("ArrowRight");
          await cup.press("=");
          await d.locator(".top h2").click();
          await shot("square-corner-lid");
          for (const element of [cup, d.locator("[data-flat]"), alert]) {
            const b = (await element.boundingBox())!;
            assert(
              b.y >= 0 && b.y + b.height <= page.viewportSize()!.height,
              "杯子、纸片和转角提醒必须同屏",
            );
          }
          await d.locator("[data-reset]").click();
          await d.locator('[data-key="layout"]').selectOption("wall");
          for (const field of ["offsetXmm", "offsetYmm", "rotationDeg"])
            await d.locator('[data-key="' + field + '"]').fill("0");
          await paper.selectOption("natural");
          await ink.check();
          await choose(d, "two-pages.pdf", samplePdf(), "application/pdf");
          await d.locator("[data-thumbs] button").nth(1).click();
          await page.waitForFunction(
            () =>
              document
                .querySelector("[data-thumbs] button:nth-child(2)")
                ?.getAttribute("aria-pressed") === "true",
          );
          await shot("pdf-pages", "[data-pages]");
          if (local && !mobile) {
            await d.locator('[data-key="widthMm"]').fill("40");
            await painted(page);
            await d.locator("[data-add]").click();
            if (!(await d.locator("[data-next]").isVisible())) {
              await page.waitForTimeout(700);
              if (!(await d.locator("[data-next]").isVisible()))
                await d.locator("[data-add]").click();
            }
            await d.locator("[data-next]").waitFor();
            await localMail(page, origin, out);
          }
        } else if (slug === RECT) {
          await choose(
            d,
            "tiny-bitmap.pdf",
            samplePdf("bitmap"),
            "application/pdf",
          );
          await d.locator("[data-alerts]").filter({ hasText: /300/ }).waitFor();
          await shot("pdf-low-resolution", "[data-alerts]");
          await choose(
            d,
            "print-compatible.ai",
            samplePdf("cmyk"),
            "application/pdf",
          );
          await d
            .locator("[data-alerts]")
            .filter({ hasText: /CMYK|屏幕颜色/ })
            .waitFor();
          await shot("ai-preview", mobile ? undefined : "[data-alerts]");
          await choose(
            d,
            "with-white-paper.pdf",
            samplePdf("whitepage"),
            "application/pdf",
          );
          await painted(page);
          const flatBefore = await d
            .locator("[data-flat]")
            .evaluate((c) => (c as HTMLCanvasElement).toDataURL());
          await d.locator('[data-key="removeWhite"]').check();
          await painted(page);
          assert.notEqual(
            await d
              .locator("[data-flat]")
              .evaluate((c) => (c as HTMLCanvasElement).toDataURL()),
            flatBefore,
            "去除 PDF 白底",
          );
          await d.locator('[data-key="removeWhite"]').uncheck();
          await choose(d, "spot.pdf", samplePdf("spot"), "application/pdf");
          await d
            .locator("[data-alerts]")
            .filter({ hasText: /CMYK|屏幕颜色/ })
            .waitFor();
          await choose(d, "original.ai", oldAi, "application/postscript");
          await d
            .locator("[data-file-note]")
            .filter({ hasText: /Illustrator/ })
            .waitFor();
          await shot("ai-original", "[data-file-note]");
          await choose(d, "source.eps", sampleEps, "application/postscript");
          assert(await d.locator("[data-file-note]").isVisible());
          assert(!(await d.locator("[data-count]").textContent())?.trim());
        }
        assert(
          !requests.some(
            (u) =>
              /pdf\.worker|artwork-support/.test(u) &&
              new URL(u).origin !== origin,
          ),
        );
        assert.deepEqual(errors, []);
        console.log(key, suffix, "通过");
      } finally {
        await page.close();
      }
    }
}
