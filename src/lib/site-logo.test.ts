import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { fileURLToPath } from "node:url";
import site from "../data/site.json";
import { locales, isChinese } from "../i18n/locales";
import { wordmarkFrame } from "./site-logo";

describe("Junbeili logo", () => {
  it("keeps the Chinese logo and does not crop an unrelated replacement", () => {
    expect(wordmarkFrame("zh", site.logo)).toBeUndefined();
    expect(wordmarkFrame("zh-hant", site.logo)).toBeUndefined();
    expect(
      wordmarkFrame("en", "../assets/images/site/other.png"),
    ).toBeUndefined();
    expect(wordmarkFrame("en")).toBeUndefined();
  });

  it("ends the wordmark in the transparent gap before the Chinese characters", async () => {
    const frame = wordmarkFrame("en", site.logo)!;
    for (const locale of locales.filter((code) => !isChinese(code))) {
      expect(wordmarkFrame(locale, site.logo)).toEqual(frame);
    }
    const file = fileURLToPath(
      new URL("../data/" + site.logo, import.meta.url),
    );
    const { data, info } = await sharp(file)
      .extractChannel("alpha")
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(wordmarkFrame("en", file)).toEqual(frame);
    expect(frame.width).toBe(info.width);
    const end = frame.height * info.width;
    expect(
      data.subarray(end - 2 * info.width, end - info.width).some(Boolean),
    ).toBe(true);
    expect(
      data.subarray(end - info.width, end + info.width).some(Boolean),
    ).toBe(false);
    expect(data.subarray(end + info.width).some(Boolean)).toBe(true);
  });
});
