import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { CUP, SQUARE, RECT, printSizes } from "./print-products";
import {
  newDesign,
  parseDesign,
  placements,
  inkCoverage,
  designAlerts,
} from "./blank-design";
import { parseProductTechnicalSpec } from "./product-technical-schema";
import { sheetProfile } from "./blank-profile";
import { printChannel, paleArtwork, removePaperBackground } from "./paper-ink";
import {
  checkFile,
  checkBytes,
  MAX_SOURCE,
  MAX_ATTACHMENTS,
} from "./design-files";
import { oldAi, sampleEps, samplePdf } from "../../scripts/artwork-samples";
describe.each([CUP, SQUARE, RECT] as const)("%s 原纸和设计", (slug) => {
  const spec = parseProductTechnicalSpec(
    JSON.parse(readFileSync("data/product-specs/" + slug + ".json", "utf8")),
  );
  const s = sheetProfile(spec);
  it("白墨仅在本色纸生效，页码和分辨率可恢复", () => {
    for (const basePaper of ["white", "natural"] as const) {
      const d = {
        ...newDesign("outside", spec.basePaper![basePaper].hex, slug),
        basePaper,
        whiteInk: true,
        layout: "wrap" as const,
        format: "pdf",
        page: 2,
        renderDpi: 302,
        compensate: true,
      };
      const imp = parseDesign(JSON.parse(JSON.stringify(d)));
      expect(imp).toMatchObject({
        product: slug,
        variant: printSizes[slug],
        page: 2,
        renderDpi: 302,
        basePaper,
        whiteInk: basePaper === "natural",
        compensate: slug === CUP,
      });
    }
    expect(spec.whiteInk?.value).toBe(true);
  });
  if (slug !== CUP)
    it("按工厂的四边纸片提示折叠和待定纸段", () => {
      const c = s.corner!,
        f = c.folds[0]!,
        x = f.reduce((n, p) => n + p[0], 0) / f.length,
        y = f.reduce((n, p) => n + p[1], 0) / f.length;
      expect(
        designAlerts(inkCoverage(s, [{ x, y, weight: 1 }]), 12, null, true),
      ).toContain("cornerFold");
      const segment = c.bands[1]![0]!,
        outer = c.bands[2]![0]!;
      expect(
        inkCoverage(s, [
          {
            x: (segment[0] + outer[0]) / 2,
            y: (segment[1] + outer[1]) / 2,
            weight: 1,
          },
        ]).unknown,
      ).toBe(true);
      const marks = placements(
        s,
        { ...newDesign("outside", "#ffffff", slug), layout: "wrap", count: 4 },
        1,
      );
      expect(marks).toHaveLength(4);
      expect(marks[0]!.x).toBe(0);
      expect(inkCoverage(s, [{ ...marks[0]!, weight: 1 }]).hidden).toBe(0);
    });
});
it("本色纸透出白色油墨空位，白墨略透纸色，透明不触发浅色提醒", () => {
  expect(printChannel(164, 255, false, 196)).toBe(164);
  expect(printChannel(164, 126, false, 196)).toBeLessThan(126);
  const kraft = [181, 151, 103];
  for (const ink of [
    [220, 55, 65],
    [33, 126, 200],
    [251, 198, 55],
    [255, 255, 255],
  ]) {
    for (const [i, channel] of ink.entries()) {
      const white = printChannel(196, channel, false, 196);
      const under = printChannel(kraft[i]!, channel, true, 196);
      const raw = printChannel(kraft[i]!, channel, false, 196);
      expect(under).toBeGreaterThanOrEqual(raw);
      expect(white - under).toBeLessThanOrEqual(10);
      expect(under).toBeLessThanOrEqual(white);
    }
  }
  expect(paleArtwork(Uint8ClampedArray.of(255, 255, 255, 0))).toBe(false);
  expect(paleArtwork(Uint8ClampedArray.of(245, 232, 238, 255))).toBe(true);
});
it("5039 定制取色与 M21 方杯的两种原纸一致", () => {
  const paper = (slug: string) =>
    JSON.parse(readFileSync("data/product-specs/" + slug + ".json", "utf8"))
      .basePaper;
  const round = paper(CUP),
    square = paper(SQUARE);
  expect(round.natural.hex).toBe(square.natural.hex);
  expect(round.white.hex).toBe(square.white.hex);
});
it("接受自制稿件并核对文件头、单份 20 MB 和合计 25 MB", async () => {
  for (const [name, bytes] of [
    ["vector.pdf", samplePdf("vector")],
    ["press.ai", samplePdf("cmyk")],
    ["old.ai", oldAi],
    ["only.eps", sampleEps],
  ] as const) {
    await expect(
      checkFile(new File([Uint8Array.from(bytes)], name), "logo"),
    ).resolves.toBeUndefined();
  }
  for (const ext of ["pdf", "ai", "eps", "psd", "cdr"])
    await expect(
      checkFile(new File(["plain text"], "shape." + ext), "logo"),
    ).rejects.toThrow();
  await expect(
    checkFile(new File([new Uint8Array(MAX_SOURCE + 1)], "large.ai"), "logo"),
  ).rejects.toThrow("payload_too_large");
  expect(() =>
    checkBytes([
      { logo: new File([new Uint8Array(14_000_000)], "a.ai") },
      {
        logo: new File(
          [new Uint8Array(MAX_ATTACHMENTS - 14_000_000 + 1)],
          "b.pdf",
        ),
      },
    ]),
  ).toThrow("payload_too_large");
});

it("旧版圆杯草稿能恢复，非预览文件按格式核对", async () => {
  const legacy: Record<string, unknown> = {
    ...newDesign("outside", "#bd8f69"),
    version: 1,
  };
  for (const k of ["format", "page", "renderDpi", "basePaper", "whiteInk"])
    delete legacy[k];
  expect(parseDesign(legacy)).toMatchObject({
    version: 2,
    product: CUP,
    basePaper: "natural",
    whiteInk: false,
  });
  const psd = Buffer.alloc(28);
  psd.write("8BPS");
  psd.writeUInt16BE(1, 4);
  psd.writeUInt16BE(3, 12);
  psd.writeUInt32BE(1, 14);
  psd.writeUInt32BE(1, 18);
  const cdr = Buffer.alloc(20);
  cdr.write("RIFF");
  cdr.writeUInt32LE(12, 4);
  cdr.write("CDR6", 8);
  for (const [name, bytes] of [
    ["original.psd", psd],
    ["original.cdr", cdr],
  ] as const)
    await expect(
      checkFile(new File([Uint8Array.from(bytes)], name), "production"),
    ).resolves.toBeUndefined();
  await expect(
    checkFile(new File(["PK regular file"], "original.cdr"), "production"),
  ).rejects.toThrow();
});

it("去除纸边白底并保留彩线围住的白色", () => {
  const pixels = new Uint8ClampedArray(5 * 5 * 4).fill(255);
  for (const i of [6, 7, 8, 11, 13, 16, 17, 18]) pixels[i * 4] = 0;
  removePaperBackground(pixels, 5, 5);
  expect(pixels[3]).toBe(0);
  expect(pixels[12 * 4 + 3]).toBe(255);
});
