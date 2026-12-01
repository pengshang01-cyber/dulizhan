import sharp from "sharp";
import { strict as assert } from "node:assert";
import { join } from "node:path";
import type { Browser, Locator, Page } from "playwright";
import { openStudio } from "./customizer-review.ts";
import { samplePdf, sampleEps, oldAi, sampleWhite } from "./artwork-samples.ts";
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
    await page.goto(origin + "/contact/?from=inquiry#quote");
    const form = page.locator("[data-inquiry-form]");
    await form.locator('[name="name"]').fill("Customizer review");
    await form.locator('[name="email"]').fill("buyer@example.com");
    await form.locator('[name="country"]').selectOption("US");
    await form
      .locator('[name="message"]')
      .fill("Local artwork attachment check.");
    await form.locator("button[type=submit]").scrollIntoViewIfNeeded();
    await form.locator("[data-test-turnstile]").waitFor();
    const sent = page.waitForResponse(
      (r) => r.url() === origin + "/api/inquiry",
    );
    await form.locator("button[type=submit]").click();
    const response = await sent;
    assert.equal(response.status(), 200, await response.text());
    await page.waitForURL("**/thank-you/");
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
          await page.screenshot({
            path: join(out, name + "-" + suffix + ".png"),
            animations: "disabled",
          });
        };
        await choose(d, "colour.pdf", samplePdf("vector"), "application/pdf");
        await d.locator("[data-count]").filter({ hasText: /\d/ }).waitFor();
        assert(!(await ink.isVisible()));
        await shot(key + "-white-colour");
        await choose(d, "white-mark.svg", sampleWhite, "image/svg+xml");
        await paper.selectOption("natural");
        await d
          .locator("[data-alerts]")
          .filter({ hasText: /Light artwork|白色或浅色/ })
          .waitFor();
        if (slug === SQUARE)
          await d.locator("[data-lid]").selectOption("closed");
        const before = await d
          .locator("[data-flat]")
          .evaluate((c) => (c as HTMLCanvasElement).toDataURL());
        await shot(key + "-natural-off");
        await ink.check();
        await painted(page);
        assert.notEqual(
          await d
            .locator("[data-flat]")
            .evaluate((c) => (c as HTMLCanvasElement).toDataURL()),
          before,
        );
        await shot(key + "-natural-on");
        if (slug !== CUP)
          assert.equal(await d.locator('[data-key="compensate"]').count(), 0);
        if (slug === SQUARE) {
          await choose(d, "two-pages.pdf", samplePdf(), "application/pdf");
          await d.locator("[data-thumbs] button").nth(1).click();
          await page.waitForFunction(
            () =>
              document
                .querySelector("[data-thumbs] button:nth-child(2)")
                ?.getAttribute("aria-pressed") === "true",
          );
          await shot("pdf-pages", "[data-pages]");
          await d.locator('[data-key="layout"]').selectOption("free");
          const sheet = JSON.parse((await d.getAttribute("data-sheet"))!);
          const f = sheet.corner.folds[0] as number[][];
          const center = [0, 1].map(
            (k) => f.reduce((a, p) => a + p[k]!, 0) / f.length,
          );
          await d.locator('[data-key="widthMm"]').fill("4");
          await d.locator('[data-key="offsetXmm"]').fill(center[0]!.toFixed(2));
          await d.locator('[data-key="offsetYmm"]').fill(center[1]!.toFixed(2));
          await d
            .locator("[data-alerts]")
            .filter({ hasText: /corner will|转角会被/ })
            .waitFor();
          await shot("square-corner-lid", "[data-alerts]");
          if (local && !mobile) {
            await d.locator('[data-key="widthMm"]').fill("40");
            await d.locator('[data-key="layout"]').selectOption("wall");
            await d.locator('[data-key="offsetXmm"]').fill("0");
            await d.locator('[data-key="offsetYmm"]').fill("0");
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
