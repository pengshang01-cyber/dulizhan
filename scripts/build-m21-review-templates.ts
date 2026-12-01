import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import sharp from "sharp";
import { parseProductTechnicalSpec } from "../src/lib/product-technical-schema.ts";

type Point = [number, number];
type Axis = {
  side: string;
  formedBaseMm: number;
  outerWallMm: number;
  rimPaperMm: number;
  estimatedCenterToEdgeMm: number;
  residualPerSideMm: number;
  residualWholeMm: number;
};
interface Layout {
  cut: (string | number)[][];
  bands: Point[][];
  folds: Point[][];
  axes: Axis[];
  center: Point;
  bounds: [number, number, number, number];
  pleats: number;
}
const review = "docs/reviews/M21/templates";
const work = ".astro/m21-measured-proof";
const requested = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
if (requested && !["rectangular", "square"].includes(requested))
  throw Error("规格无效");
const round = (n: number) => +n.toFixed(3);
const outline = (points: Point[]) =>
  "M" + points.map(([x, y]) => round(x) + " " + round(y)).join("L") + "Z";
const cutPath = (l: Layout) => l.cut.map((c) => c.join(" ")).join(" ");
const paths = (l: Layout) => l.bands.map(outline);
function text(x: number, y: number, s: string, extra = "") {
  return `<text x="${x}" y="${y}" ${extra}>${s}</text>`;
}
const fonts = 'font-family="Arial, Microsoft YaHei, sans-serif"';

function template(l: Layout, square: boolean, zh: boolean) {
  const tr = (en: string, cn: string) => (zh ? cn : en);
  const [left, top, right, bottom] = l.bounds;
  const [base, wall, rim] = paths(l);
  const die = cutPath(l);
  const col = 208;
  const label = (y: number, s: string, attrs = "") => text(col, y, s, attrs);
  const head = (y: number, s: string) =>
    label(y, s, 'font-size="3.8" font-weight="700"');
  const legend = (y: number, fill: string, s: string) =>
    `<rect x="${col}" y="${y - 3}" width="5.5" height="3.5" fill="${fill}" stroke="#817969" stroke-width=".15"/>` +
    text(col + 8, y, s);
  const dx = 102 - (left + right) / 2,
    dy = 110 - (top + bottom) / 2;
  let notes = "";
  const axes = square ? [l.axes[0]] : [l.axes[1], l.axes[0]];
  for (const [i, a] of axes.entries()) {
    const side = square
      ? tr("All four sides", "方杯每一边")
      : a.side === "longSide"
        ? tr("At the long side", "长方杯长边正中")
        : tr("At the short side", "长方杯短边正中");
    notes +=
      label(102 + 18 * i, side, 'font-weight="700"') +
      label(
        107 + 18 * i,
        `${a.formedBaseMm / 2} + ${a.outerWallMm} + ${a.rimPaperMm} = ${a.estimatedCenterToEdgeMm} mm`,
      ) +
      label(
        112 + 18 * i,
        tr("Extra per side", "每侧多出") +
          `  ${a.residualPerSideMm.toFixed(2)} mm`,
      );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="297mm" height="210mm" viewBox="0 0 297 210" ${fonts} font-size="3.25" fill="#273935">
<defs><path id="cut" d="${die}"/><pattern id="unassigned" width="2" height="2" patternUnits="userSpaceOnUse" patternTransform="rotate(38)"><rect width="2" height="2" fill="#fff2d7"/><path d="M0 0V2" stroke="#a76c36" stroke-width=".48"/></pattern>
<mask id="inside"><use href="#cut" fill="white" stroke="black" stroke-width="6" stroke-linejoin="round"/></mask></defs>
<rect width="297" height="210" fill="white"/>
${text(8, 11, tr("FACTORY ARTWORK STUDY", "工厂印刷位置核对图"), 'font-size="3.1" letter-spacing=".55" fill="#55716c"')}
${text(8, 21, square ? tr("Square rolled-rim cup", "方形卷口杯") : tr("Rectangular rolled-rim cup", "长方形卷口杯"), 'font-weight="700" font-size="7.3"')}
${label(13, tr("OUTSIDE PRINT", "印在纸片外侧"), 'font-size="3.5" font-weight="700"')}
${label(19, tr("Actual size", "刀模原尺寸") + "  ·  " + Math.round(right - left) + " × " + Math.round(bottom - top) + " mm")}
<g transform="translate(${dx} ${dy})">
<use href="#cut" fill="none" stroke="#ac6157" stroke-width="6.36" stroke-linejoin="round"/><use href="#cut" fill="#f3e3c0" stroke="#fffaf4" stroke-width="5.95" stroke-linejoin="round"/>
<use href="#cut" fill="#f3e3c0"/><path d="${rim}" fill="url(#unassigned)" stroke="#ab8650" stroke-width=".26"/>
<path d="${wall}" fill="#faf7ed" stroke="#ac895a" stroke-width=".28"/>
${l.folds.map((poly) => `<path d="${outline(poly)}" fill="#80a6a0" fill-opacity=".8"/>`).join("")}
<path d="${base}" fill="#deece7" stroke="#438071" stroke-width=".32"/>
<use href="#cut" fill="none" stroke="#337c90" stroke-width="6.52" stroke-linejoin="round" mask="url(#inside)"/>
<use href="#cut" fill="none" stroke="#283633" stroke-width=".4"/>
${text(l.center[0], l.center[1] + 1, tr("CUP BASE", "杯底"), 'text-anchor="middle" font-size="3.5"')}
</g>
${head(34, tr("Reading the paper", "纸上的位置"))}
${legend(43, "#deece7", tr("Cup base", "杯底"))}${legend(50, "#faf7ed", tr("Wall to the underside of the rim", "杯壁，量到卷边下沿"))}
${legend(57, "#80a6a0", tr("Corner folds · approximate", "转角里会被遮住的纸，大致位置"))}
${legend(64, "#f3e3c0", tr("Opened rim strip", "掰开摊平的卷边"))}
${legend(71, "url(#unassigned)", tr("Extra paper · location unknown", "对不上的纸，压杯后去向待确认"))}
${label(79, tr("Black = factory cut. Red = bleed.", "黑线为刀模边，红线为出血线。"))}
${label(84, tr("Blue = safety. Both allowances: 3 mm, provisional.", "蓝线为安全线。两线各留 3 mm，待工厂确认。"), 'font-size="3"')}
${head(95, tr("Centre to cut edge", "从纸中心量到纸边"))}${notes}
${head(145, tr("How to use this drawing", "使用说明"))}
${label(153, tr("Base half + outside wall + opened rim.", "杯底的一半，加上杯壁长，再加卷边纸宽。"))}
${label(160, tr("Keep the extra paper separate in the preview.", "斜线区单独留出，效果图跳过这段。"))}
${label(167, tr("Its position after forming is unknown.", "斜线的位置只是方便看图。"))}
${label(174, tr("Corners are estimated between measured sides.", "转角之间按相邻两边画示意。"))}
${label(181, tr("Confirm placement on a printed sample.", "正式印刷位置以实物打样为准。"))}
${label(188, tr("Folds per corner", "每个转角的折数") + "  " + l.pleats)}
<path d="M9 199v3m0-1.5h50m0-1.5v3" stroke="#273935" fill="none" stroke-width=".4"/>
${text(63, 202, tr("50 mm · print at 100% / actual size", "50 mm · 打印请选择实际大小（100%）"))}
${text(288, 202, tr("A4  ·  DRAWING FOR REVIEW", "A4  ·  核对用图"), 'text-anchor="end" font-size="3"')}
</svg>\n`;
}

// 同一张原纸上印方格、直边与角上的同一枚标记。灰橙色只供审核差数，不印到模型上。
function ink(l: Layout) {
  const [x, y, x2, y2] = l.bounds;
  const [base, wall, rim] = l.bands;
  const logo = (i: number, angle: number) => {
    const cx = base[i][0] * 0.45 + wall[i][0] * 0.55,
      cy = base[i][1] * 0.45 + wall[i][1] * 0.55;
    return `<g transform="translate(${cx} ${cy}) rotate(${angle})"><rect x="-13" y="-4.3" width="26" height="8.6" rx="1.2" fill="#173d4d"/><text x="0" y="2.65" text-anchor="middle" font-family="Arial,sans-serif" font-weight="bold" font-size="8" fill="white">PIKO</text></g>`;
  };
  const [cx, cy] = l.center;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${round(x2 - x)}mm" height="${round(y2 - y)}mm" viewBox="${x} ${y} ${x2 - x} ${y2 - y}">
<defs><clipPath id="paper"><path d="${cutPath(l)}"/></clipPath><pattern id="grid" patternUnits="userSpaceOnUse" width="5" height="5" x="${cx}" y="${cy}"><path d="M0 5V0H5" fill="none" stroke="#47858c" stroke-width=".45"/></pattern></defs>
<g clip-path="url(#paper)"><path d="${cutPath(l)}" fill="#fff6de"/><path d="${cutPath(l)}" fill="url(#grid)"/>
<path d="${outline(rim)} ${outline(wall)}" fill-rule="evenodd" fill="#efac49"/>
<path d="${outline(base.map((p, i) => [p[0] * 0.45 + wall[i][0] * 0.55, p[1] * 0.45 + wall[i][1] * 0.55]))}" stroke="#b44d35" stroke-width="1" fill="none"/>
${logo(64, 0)}${logo(128, 37)}
<circle cx="${cx}" cy="${cy}" r="5" stroke="#b44d35" stroke-width=".75" fill="none"/><path d="M${cx - 7} ${cy}h14M${cx} ${cy - 7}v14" stroke="#173d4d" stroke-width=".45"/>
</g></svg>`;
}

await mkdir(review, { recursive: true });
await mkdir(work, { recursive: true });
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
);
try {
  for (const shape of requested ? [requested] : ["square", "rectangular"]) {
    const source = `data/product-specs/pet-coated-${shape}-rolled-rim-cups.json`;
    parseProductTechnicalSpec(JSON.parse(await readFile(source, "utf8")));
    const python =
      process.env.PYTHON ||
      (process.platform === "win32" ? "python" : "python3");
    const layout: Layout = JSON.parse(
      execFileSync(python, ["scripts/blender/corner_print_layout.py", source], {
        encoding: "utf8",
        maxBuffer: 2_000_000,
      }),
    );
    const flat = ink(layout);
    await sharp(Buffer.from(flat), { density: 250 })
      .resize({ width: 1920 })
      .png()
      .toFile(work + "/" + shape + "-ink.png");
    for (const locale of ["en", "zh"]) {
      const svg = template(layout, shape === "square", locale === "zh");
      const stem = `${review}/${shape}-blank-${locale}`;
      await writeFile(stem + ".svg", svg);
      const page = await browser.newPage();
      try {
        await page.setContent(
          `<!DOCTYPE html><html lang="${locale}"><meta charset="utf-8"><title>${shape} · ${locale}</title><style>@page{size:A4 landscape;margin:0}body{margin:0}svg{display:block}</style>${svg}</html>`,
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
