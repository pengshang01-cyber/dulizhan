import assert from "node:assert/strict";
import { chromium } from "playwright";
import { installTurnstileFixture } from "./inquiry-browser-fixture.ts";

// 只连本机。启动网站时可设置公开测试站点编号；验证码和询盘响应都在浏览器里模拟。
const origin = new URL(process.argv[2] || "http://127.0.0.1:4321");
assert(
  ["127.0.0.1", "localhost"].includes(origin.hostname),
  "请使用本机预览地址",
);
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH && { executablePath: process.env.CHROME_PATH }),
});
const slug = "pet-coated-round-rolled-rim-baking-cups";
try {
  for (const prefix of ["", "/zh"]) {
    const page = await browser.newPage({
      viewport: { width: 375, height: 812 },
    });
    await installTurnstileFixture(page);
    let submissions = 0;
    await page.route("**/api/inquiry", async (route) => {
      const payload = route.request().postDataJSON();
      assert.equal(payload.locale, prefix ? "zh" : "en");
      assert.equal(payload.productSlug, slug);
      assert.equal(payload.email, "buyer@example.test");
      submissions++;
      await route.fulfill({
        status: submissions === 1 ? 503 : 200,
        json:
          submissions === 1 ? { ok: false, code: "unavailable" } : { ok: true },
      });
    });
    const bar = page.locator("[data-mobile-quote]");
    const button = bar.locator("a");
    const contact = page.locator("[data-contact-float]");
    await page.goto(new URL(prefix + "/", origin).href);
    await button.waitFor();
    const linkBox = await button.boundingBox();
    const contactBox = await contact.boundingBox();
    assert(linkBox && contactBox && linkBox.x + linkBox.width <= contactBox.x);
    assert.equal(await button.getAttribute("href"), prefix + "/contact/#quote");
    assert.equal(await button.getAttribute("data-track"), "quote_button_click");

    const menu = page.locator("[data-mobile-menu] summary");
    await menu.click();
    await bar.waitFor({ state: "hidden" });
    await menu.click();
    await bar.waitFor();
    if (prefix) {
      await contact.click();
      await page.locator("[data-wechat-dialog][open]").waitFor();
      await bar.waitFor({ state: "hidden" });
      await page.keyboard.press("Escape");
      await bar.waitFor();
    }

    // 即使当前没填统计编号，也验证将来显示同意横幅时会收起底栏。
    await page.evaluate(() => {
      const banner = document.createElement("section");
      banner.dataset.cookieConsent = "";
      banner.id = "qa-consent";
      document.body.append(banner);
    });
    await bar.waitFor({ state: "hidden" });
    await page.locator("#qa-consent").evaluate((node) => node.remove());
    await bar.waitFor();
    await page.setViewportSize({ width: 1440, height: 900 });
    await bar.waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 375, height: 812 });

    const productPath =
      prefix + "/products/rolled-rim-baking-cups/" + slug + "/";
    await page.goto(new URL(productPath, origin).href);
    await bar.waitFor();
    assert.equal(
      await page
        .locator('[aria-labelledby="related-title"] article a[href]')
        .count(),
      4,
    );
    const expected = prefix + "/contact/?product=" + slug + "#quote";
    assert.equal(await button.getAttribute("href"), expected);
    await page.locator("[data-customize-cup]").first().click();
    await page.locator("#cup-customizer[open]").waitFor();
    await bar.waitFor({ state: "hidden" });
    await page.locator("#cup-customizer [data-close]").click();

    await page.locator("#quote-email").focus();
    await bar.waitFor({ state: "hidden" });
    await page.locator("#quote-email").blur();
    await page.locator("#quote-email").scrollIntoViewIfNeeded();
    await page.waitForFunction(() =>
      document
        .querySelector("[data-mobile-quote]")
        ?.hasAttribute("data-form-visible"),
    );
    await bar.waitFor({ state: "hidden" });
    await page.evaluate(() => window.scrollTo(0, 0));
    await bar.waitFor();
    await button.click();
    await page.waitForURL(new URL(expected, origin).href);
    assert.equal(await bar.count(), 0);
    const form = page.locator("[data-inquiry-form]");
    assert.deepEqual(
      await form
        .locator("[required]")
        .evaluateAll((fields) =>
          fields.map((field) => field.getAttribute("name")).sort(),
        ),
      ["email", "message"],
    );
    assert.equal(
      await form.locator('[name="email"]').getAttribute("autocomplete"),
      "email",
    );
    assert.equal(
      await form.locator('[name="phone"]').getAttribute("type"),
      "tel",
    );
    const submit = form.locator("[data-form-submit]");
    await submit.click();
    await form.locator('[data-field-error="email"]').waitFor();
    await form.locator('[name="email"]').fill("buyer@example.test");
    await form
      .locator('[name="message"]')
      .fill("Local browser test for a sample inquiry.");
    await form.locator("[data-test-turnstile]").waitFor();
    await submit.click();
    await form.locator("[data-form-error]").waitFor();
    assert(
      (await form.locator("[data-form-error-message]").textContent())?.trim(),
    );
    assert.equal(
      await form.locator('[name="email"]').inputValue(),
      "buyer@example.test",
    );
    await submit.click();
    await page.waitForURL(new URL(prefix + "/thank-you/", origin).href);
    assert((await page.locator("main ol li").count()) >= 2);
    assert.equal(submissions, 2);
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    await page.close();
    console.log(
      (prefix ? "中文" : "英文") +
        "通过：375px 和桌面、报价入口、打开弹窗、推荐产品、报价失败重试和感谢页。",
    );
  }
} finally {
  await browser.close();
}
