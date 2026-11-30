import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium, type Page } from "playwright";
import {
  parseProductTechnicalSpec,
  verifiedValue,
  type CornerBlank,
  type ProductTechnicalSpec,
} from "../src/lib/product-technical-schema.ts";

// 核对版在 A4 横向页面上使用毫米坐标。整页打印 100% 时，工厂裁切路径保持原尺寸。
const out = "docs/reviews/M21/templates";
const shapes = ["square", "rectangular"];
const only = process.argv.find((arg) => arg.startsWith("--only="))?.slice(7);
if (only && !shapes.includes(only))
  throw new Error("--only 需要 square 或 rectangular");
const marginDemoMm = 3;
const n = (v: number) => +v.toFixed(4);

function size(value: number | undefined) {
  if (value === undefined) throw new Error("模板缺少核实过的毫米尺寸");
  return value;
}

// 用浏览器实际构造的工厂裁线求水平中截，保留短直段带来的边长差。
async function centerSpan(page: Page, b: CornerBlank) {
  return page.evaluate(
    (d) => {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", d);
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.appendChild(p);
      document.body.appendChild(svg);
      const box = p.getBBox();
      const y = box.y + box.height / 2;
      const perimeter = p.getTotalLength();
      const steps = Math.ceil(perimeter / 0.2);
      const hits: number[] = [];
      let previous = p.getPointAtLength(0);
      for (let i = 1; i <= steps; i++) {
        const next = p.getPointAtLength((perimeter * i) / steps);
        if (previous.y > y !== next.y > y)
          hits.push(
            previous.x +
              ((next.x - previous.x) * (y - previous.y)) /
                (next.y - previous.y),
          );
        previous = next;
      }
      svg.remove();
      if (hits.length !== 2) throw new Error("实际刀线未形成两个中心交点");
      return Math.abs(hits[1]! - hits[0]!);
    },
    b.cutPathMm.map((op) => op.join(" ")).join(" "),
  );
}

function proofSvg(
  spec: ProductTechnicalSpec,
  locale: "zh" | "en",
  cutSpan: number,
) {
  const b = spec.blank;
  if (!b || b.shape === "circle" || verifiedValue(b.printSide) !== "outside")
    throw new Error("核对版需要方形裁片和确认的外印面");
  const variant = spec.variants.find((v) => v.id === b.variant)!;
  const body = variant.body;
  const g = body.geometry;
  const w = size(verifiedValue(b.lengthMm)),
    h = size(verifiedValue(b.widthMm));
  const baseX = size(verifiedValue(g.baseLengthMm)),
    baseY = size(verifiedValue(g.baseWidthMm));
  const topX = size(verifiedValue(g.topLengthMm)),
    topY = size(verifiedValue(g.topWidthMm));
  const height = size(verifiedValue(g.heightMm)),
    folds = size(verifiedValue(body.pleatsPerCorner));
  const curl = size(verifiedValue(body.rimWidthMm));
  const cx = w / 2,
    cy = h / 2,
    halfX = baseX / 2,
    halfY = baseY / 2;
  const slopeX = Math.hypot(height, (topX - baseX) / 2);
  const slopeY = Math.hypot(height, (topY - baseY) / 2);
  const rimX = halfX + slopeX,
    rimY = halfY + slopeY;
  const d = b.cutPathMm.map((cmd) => cmd.join(" ")).join(" ");
  const square = b.shape === "rounded-square";
  const measuredCurl = square
    ? size(verifiedValue(variant.forming?.rimPaperAtStraightMm?.squareSide))
    : 0;
  const measuredWall = square
    ? size(verifiedValue(variant.forming?.wallPaperAtStraightMm?.squareSide))
    : 0;
  const betweenStarts = square
    ? size(verifiedValue(variant.forming?.betweenRimStartsMm?.squareSide))
    : 0;
  const unrolledSpan = square
    ? size(verifiedValue(variant.forming?.unrolledCutSpanMm?.squareSide))
    : 0;
  const reconstructedSpan = betweenStarts + 2 * measuredCurl;
  const dieMinusSample = cutSpan - unrolledSpan;
  const t = (en: string, zh: string) => (locale === "zh" ? zh : en);
  const title = square
    ? t("Square rolled-rim cup", "正方形卷口杯")
    : t("Rectangular rolled-rim cup", "长方形卷口杯");
  const cutColor = "#202b2b",
    blue = "#31758a",
    purple = "#78538c",
    brown = "#675a49";
  const text = (
    x: number,
    y: number,
    label: string,
    pt = 3,
    color = cutColor,
    weight = 400,
    anchor = "start",
  ) =>
    `<text x="${n(x)}" y="${n(y)}" font-size="${pt}" fill="${color}" font-weight="${weight}" text-anchor="${anchor}">${label}</text>`;
  const line = (
    x: number,
    y: number,
    x2: number,
    y2: number,
    stroke: string,
    width = 0.35,
    attrs = "",
  ) =>
    `<path d="M ${n(x)} ${n(y)} L ${n(x2)} ${n(y2)}" stroke="${stroke}" stroke-width="${width}" fill="none" ${attrs}/>`;
  const stroke = (color: string, width: number, attrs = "") =>
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="${n(width)}" stroke-linejoin="round" ${attrs}/>`;
  const centralBox = `<rect x="${cx - halfX}" y="${cy - halfY}" width="${baseX}" height="${baseY}" fill="#f9f6f1" stroke="${brown}" stroke-width=".32" stroke-dasharray="2.1 1.4"/>`;
  // 色块只标出角部位置。未核实纸张收折的边界，因此不画逐道压线或隐藏带。
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]
    .map(([sx, sy]) => {
      const x = cx + sx * (halfX + (cx - halfX) * 0.4),
        y = cy + sy * (halfY + (cy - halfY) * 0.4);
      return (
        `<ellipse cx="${n(x)}" cy="${n(y)}" rx="15" ry="11" fill="#f3e9d6"/>` +
        text(x, y + 0.9, t("Corner", "角折区"), 2.9, brown, 600, "middle")
      );
    })
    .join("");
  // 直边中段的卷口起点候选取底半边加外包斜高，长/短轴独立计算，不延至四角。
  const rimLines = [-1, 1]
    .map(
      (s) =>
        line(
          cx + s * rimX,
          cy - 6,
          cx + s * rimX,
          cy + 6,
          purple,
          0.5,
          'stroke-dasharray="2 1"',
        ) +
        line(
          cx - 9,
          cy + s * rimY,
          cx + 9,
          cy + s * rimY,
          purple,
          0.5,
          'stroke-dasharray="2 1"',
        ),
    )
    .join("");
  const wallText = t("Flat wall", "平边"),
    centerText = t("Base footprint", "杯底外框投影");
  const left = 106 - cx,
    top = 109 - cy;
  const panelX = 211;
  const note = (y: number, en: string, zh: string) =>
    text(panelX, y, t(en, zh), 3.05);
  const heading = (y: number, en: string, zh: string) =>
    text(panelX, y, t(en, zh), 3.65, cutColor, 700);
  const row = (
    y: number,
    color: string,
    en: string,
    zh: string,
    fill = false,
    dash = "",
  ) =>
    (fill
      ? `<rect x="${panelX}" y="${y - 2.45}" width="9" height="2.6" fill="${color}"/>`
      : line(panelX, y - 0.9, panelX + 9, y - 0.9, color, 0.42, dash)) +
    text(panelX + 12, y, t(en, zh), 3.05);
  const paperSize = t("Actual size / 100%", "实际大小 / 100%");
  const labels =
    heading(38, "Layer key", "图层标识") +
    row(47, cutColor, "Factory cutting contour", "工厂裁切轮廓") +
    row(
      55,
      "#f6c8bd",
      "Bleed example · outside cut",
      "出血示意 · 裁线外",
      true,
    ) +
    row(
      63,
      "#c3dfd6",
      "Safety example · inside cut",
      "安全边距示意 · 裁线内",
      true,
    ) +
    row(
      71,
      brown,
      "Formed base bounds",
      "成杯底部外框",
      false,
      'stroke-dasharray="2.1 1.4"',
    ) +
    row(79, "#f3e9d6", "Corner region marker", "角折区域标识", true) +
    row(
      87,
      purple,
      "Candidate curl start",
      "卷口起点候选",
      false,
      'stroke-dasharray="2 1"',
    ) +
    heading(101, "Forming checks", "成型核对") +
    note(
      109,
      "Base " + baseX + " × " + baseY + " mm",
      "杯底 " + baseX + " × " + baseY + " mm",
    ) +
    note(
      116,
      "Rim " + topX + " × " + topY + " mm · Height " + height + " mm",
      "卷口 " + topX + " × " + topY + " mm · 杯高 " + height + " mm",
    ) +
    note(
      123,
      "Folds per corner " + folds + " · Rolled width " + curl + " mm",
      "每角 " + folds + " 折 · 卷边宽 " + curl + " mm",
    ) +
    note(
      132,
      square
        ? `Wall paper ${measuredWall} mm. Fold direction unmeasured.`
        : "Folds overlap clockwise viewed from above.",
      square
        ? `直壁纸长 ${measuredWall} mm，折片叠向未实测。`
        : "长方杯俯视折片顺时针叠压。",
    ) +
    note(
      139,
      square
        ? `Example margins of ${marginDemoMm} mm await approval.`
        : "Corner patches show locations only.",
      square
        ? `出血与安全边距各示意 ${marginDemoMm} mm，待签样。`
        : "四个色块仅指角部位置。",
    ) +
    note(
      146,
      square
        ? "Slant-based curl marks await registration."
        : "Fold lines and hidden portions await proof.",
      square
        ? "起卷线按外包斜高示意，折线与遮挡待核。"
        : "折线、遮挡范围须用成型样核准。",
    ) +
    heading(
      156,
      square ? "Flattened sample vs. cutting die" : "Before artwork release",
      square ? "展平样杯与刀模核对" : "印前确认",
    ) +
    note(
      163,
      square
        ? `B–E between curl starts measured ${betweenStarts} mm.`
        : "Example margins of " + marginDemoMm + " mm await approval.",
      square
        ? `B–E 两侧起卷线之间实测 ${betweenStarts} mm。`
        : "出血与安全边距各示意 " + marginDemoMm + " mm，待签样。",
    ) +
    note(
      170,
      square
        ? `A–F between cut edges measured ${unrolledSpan} mm.`
        : "Straight-wall slants locate the curl marks.",
      square
        ? `A–F 完全展平后两裁切边实测 ${unrolledSpan} mm。`
        : "卷口候选线取自平直侧壁的外包斜高。",
    ) +
    note(
      177,
      square
        ? `Including both curls, ${measuredCurl} + ${betweenStarts} + ${measuredCurl} = ${reconstructedSpan} mm.`
        : "Blank lengths exceed the one-turn model.",
      square
        ? `加两侧卷入段，${measuredCurl} + ${betweenStarts} + ${measuredCurl} = ${reconstructedSpan} mm。`
        : "原片余长超过单圈卷边模型用量。",
    ) +
    note(
      184,
      square
        ? `Die centre span ${cutSpan.toFixed(2)} mm.`
        : "Verify intake on the long and short sides.",
      square
        ? `刀模水平中心线两裁切边相距 ${cutSpan.toFixed(2)} mm。`
        : "长、短边的卷边耗纸量须分别核准。",
    ) +
    note(
      191,
      square
        ? `Die minus sample = ${dieMinusSample.toFixed(2)} mm. Verify alignment.`
        : "Confirm the flat-to-formed correspondence.",
      square
        ? `刀模减展平样杯为 ${dieMinusSample.toFixed(2)} mm，配准待核。`
        : "平片与成型位置的对应关系待核。",
    );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="297mm" height="210mm" viewBox="0 0 297 210" xml:lang="${locale}" font-family="Arial, Microsoft YaHei, Noto Sans CJK SC, sans-serif">
<title>${title} · ${t("forming review", "工艺核对版")}</title>
<defs><clipPath id="blank-interior"><path d="${d}"/></clipPath></defs>
<rect width="297" height="210" fill="white"/>
${text(9, 13, title, 6.8, cutColor, 700)}
${text(9, 21, t("Forming review · Exterior print face · Factory sign-off pending", "工艺核对版 · 成杯外印面 · 待工厂签样"), 3.6, blue, 600)}
${text(288, 13, w + " × " + h + " mm", 5.6, cutColor, 700, "end")}
${text(288, 21, t("Raw blank bounds", "原片外框"), 3.2, cutColor, 400, "end")}
${line(9, 25, 288, 25, "#b7bcb8", 0.25)}
<g id="flat-sheet" transform="translate(${left} ${top})">
${stroke("#f6c8bd", 2 * marginDemoMm, 'id="bleed-example"')}
<path d="${d}" fill="#fff"/>
<g clip-path="url(#blank-interior)">
${corners}
${stroke("#c3dfd6", 2 * marginDemoMm, 'id="safety-example"')}
${centralBox}
${text(cx, cy - 1.2, centerText, 3.5, brown, 600, "middle")}
${text(cx, cy + 4.4, baseX + " × " + baseY + " mm", 3, brown, 400, "middle")}
${text(cx, cy - halfY - 10, wallText, 3, brown, 400, "middle")}
${text(cx, cy + halfY + 13, wallText, 3, brown, 400, "middle")}
${text(cx - halfX - 14, cy + 1.2, wallText, 3, brown, 400, "middle")}
${text(cx + halfX + 14, cy + 1.2, wallText, 3, brown, 400, "middle")}
<g id="candidate-curl">${rimLines}</g></g>
${stroke(cutColor, 0.35, 'id="factory-cut"')}
</g>
${line(206, 31, 206, 191, "#c7cbc7", 0.25)}
${labels}
${line(9, 195, 288, 195, "#b7bcb8", 0.25)}
<g id="print-scale">${line(10, 201, 60, 201, cutColor, 0.4)}${line(10, 199.3, 10, 202.7, cutColor, 0.4)}${line(60, 199.3, 60, 202.7, cutColor, 0.4)}</g>
${text(63, 202.1, "50 mm · " + paperSize, 3)}
${text(288, 202.1, t("Factory die · Page 1 · SHA-256 2be312d25f26", "工厂刀模 · 第 1 页 · SHA-256 2be312d25f26"), 2.9, cutColor, 400, "end")}
</svg>\n`;
}

await mkdir(out, { recursive: true });
// 与站点已有的 Chromium 打印工具共用依赖。配置系统 Chrome 时可指定本地路径。
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
);
try {
  for (const shape of only ? [only] : shapes) {
    const source =
      "data/product-specs/pet-coated-" + shape + "-rolled-rim-cups.json";
    const spec = parseProductTechnicalSpec(
      JSON.parse(await readFile(source, "utf8")),
    );
    for (const locale of ["en", "zh"] as const) {
      const stem = out + "/" + shape + "-blank-" + locale;
      const page = await browser.newPage();
      try {
        if (!spec.blank || spec.blank.shape === "circle")
          throw new Error("缺少方形刀线");
        const svg = proofSvg(spec, locale, await centerSpan(page, spec.blank));
        await writeFile(stem + ".svg", svg);
        await page.setContent(
          `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>${shape} · ${locale}</title><style>@page{size:A4 landscape;margin:0}body{margin:0}svg{display:block}</style></head><body>${svg}</body></html>`,
        );
        await page.evaluate(() => document.fonts.ready);
        await page.pdf({
          path: stem + ".pdf",
          preferCSSPageSize: true,
          printBackground: true,
        });
      } finally {
        await page.close();
      }
    }
  }
} finally {
  await browser.close();
}
