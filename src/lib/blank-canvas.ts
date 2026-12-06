import {
  placements,
  hiddenBand,
  ratio,
  tau,
  inkCoverage,
  type Design,
  type Sheet,
} from "./blank-design";
import { printChannel, paleArtwork, removePaperBackground } from "./paper-ink";
export interface LogoImage {
  original: HTMLCanvasElement;
  nativeWidth: number;
  vector: boolean;
  bitmapPixels?: number;
  printColors?: boolean;
}
export function hasPaleInk(c: HTMLCanvasElement) {
  const small = canvasOf(128, 128),
    ctx = small.getContext("2d")!;
  ctx.drawImage(c, 0, 0, 128, 128);
  return paleArtwork(ctx.getImageData(0, 0, 128, 128).data);
}
export const canvasOf = (w: number, h = w) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};
type Ctx = CanvasRenderingContext2D;
function arc(c: Ctx, r: number) {
  c.beginPath();
  c.arc(0, 0, r, 0, tau);
}
export async function readLogo(file: File): Promise<LogoImage> {
  const url = URL.createObjectURL(file),
    image = new Image();
  try {
    image.src = url;
    await image.decode();
    const w = image.naturalWidth,
      h = image.naturalHeight;
    if (!w || !h || w * h > 64_000_000) throw Error("invalid_design");
    const vector = /\.svg$/i.test(file.name),
      scale = Math.min(vector ? Infinity : 1, 3072 / Math.max(w, h)),
      c = canvasOf(
        Math.max(1, Math.round(w * scale)),
        Math.max(1, Math.round(h * scale)),
      );
    c.getContext("2d")!.drawImage(image, 0, 0, c.width, c.height);
    return { original: c, nativeWidth: w, vector };
  } finally {
    URL.revokeObjectURL(url);
  }
}
export function prepareInk(image: HTMLCanvasElement, p: Design) {
  const c = canvasOf(image.width, image.height),
    ctx = c.getContext("2d")!;
  ctx.drawImage(image, 0, 0);
  if (p.removeWhite) {
    const frame = ctx.getImageData(0, 0, c.width, c.height);
    removePaperBackground(frame.data, c.width, c.height);
    ctx.putImageData(frame, 0, 0);
  }
  if (p.colorMode === "mono") {
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = p.ink;
    ctx.fillRect(0, 0, c.width, c.height);
  }
  return c;
}
function path(c: Ctx, points: [number, number][]) {
  c.beginPath();
  points.forEach(([x, y], i) => {
    if (i) c.lineTo(x, y);
    else c.moveTo(x, y);
  });
  c.closePath();
}
function colorPaper(ink: HTMLCanvasElement, p: Design, whitePaper: string) {
  const out = canvasOf(ink.width, ink.height),
    ctx = out.getContext("2d")!;
  ctx.drawImage(ink, 0, 0);
  const image = ctx.getImageData(0, 0, out.width, out.height);
  const rgb = [1, 3, 5].map((i) => parseInt(p.background.slice(i, i + 2), 16));
  const under = p.basePaper === "natural" && p.whiteInk;
  const table = rgb.map((channel, index) => {
    const start = 1 + index * 2;
    const white = parseInt(whitePaper.slice(start, start + 2), 16);
    return Array.from({ length: 256 }, (_, ink) =>
      printChannel(channel, ink, under, white),
    );
  });
  for (let i = 0; i < image.data.length; i += 4)
    for (let j = 0; j < 3; j++)
      image.data[i + j] = table[j]![image.data[i + j]!]!;
  ctx.putImageData(image, 0, 0);
  return out;
}
const tintedCache = new WeakMap<
  HTMLCanvasElement,
  { key: string; image: HTMLCanvasElement }
>();
function tinted(ink: HTMLCanvasElement, p: Design, whitePaper: string) {
  const key = p.background + p.whiteInk + whitePaper;
  const prev = tintedCache.get(ink);
  if (prev?.key === key) return prev.image;
  const image = colorPaper(ink, p, whitePaper);
  tintedCache.set(ink, { key, image });
  return image;
}
export function guide(c: Ctx, s: Sheet) {
  c.save();
  c.fillStyle = "rgba(164,91,48,.16)";
  if (s.corner) {
    const [base, wall, rim, cut] = s.corner.bands;
    // 同 M21 模板：待确认纸带画斜线，角上压在里面的纸不显示印花。
    c.save();
    const ring = new Path2D();
    for (const points of [wall!, rim!]) {
      points.forEach(([x, y], i) =>
        i ? ring.lineTo(x, y) : ring.moveTo(x, y),
      );
      ring.closePath();
    }
    c.clip(ring, "evenodd");
    c.lineWidth = 0.22;
    c.strokeStyle = "#9b7049";
    for (let i = -250; i < 250; i += 2) {
      c.beginPath();
      c.moveTo(i, -120);
      c.lineTo(i + 240, 120);
      c.stroke();
    }
    c.restore();
    c.save();
    path(c, cut!);
    c.clip();
    c.lineWidth = 2 * s.safe;
    c.strokeStyle = "rgba(117,76,43,.12)";
    c.stroke();
    c.restore();
    for (const poly of s.corner.folds) {
      path(c, poly);
      c.fill();
    }
    for (const [i, points] of [base!, wall!, rim!, cut!].entries()) {
      path(c, points);
      c.strokeStyle = i === 3 ? "#36291f" : "#90745a";
      c.lineWidth = 0.3;
      c.setLineDash(i === 3 ? [] : [1, 1]);
      c.stroke();
    }
    c.restore();
    return;
  }
  s.sectors.forEach((_, i) => {
    c.beginPath();
    for (const k of [0, 1] as const) {
      for (let j = 0; j <= 22; j++) {
        const r = s.base + ((s.radius - s.base) * (k ? 22 - j : j)) / 22,
          a = hiddenBand(s, r, i)[k] * tau;
        const x = r * Math.sin(a),
          y = -r * Math.cos(a);
        if (!k && !j) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
    }
    c.closePath();
    c.fill();
  });
  for (const [r, color, dash] of [
    [s.base, "#6f6358", [1, 1]],
    [s.wall, "#a87552", [1, 1]],
    [s.radius - s.safe, "#416b55", [1.4, 1]],
    [s.radius, "#36291f", []],
  ] as const) {
    arc(c, r);
    c.setLineDash([...dash]);
    c.lineWidth = 0.34;
    c.strokeStyle = color;
    c.stroke();
  }
  c.restore();
}
let fiberTile: HTMLCanvasElement | undefined;
function drawFibers(
  ctx: Ctx,
  w: number,
  h: number,
  paper: Design["basePaper"],
) {
  if (!fiberTile) {
    fiberTile = canvasOf(128);
    const c = fiberTile.getContext("2d")!;
    let seed = 5039;
    const next = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < 1750; i++) {
      const x = next() * 128,
        y = next() * 128;
      c.strokeStyle = next() < 0.5 ? "#5b4731" : "#fff6df";
      c.lineWidth = 0.45 + next() * 0.45;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + 0.4 + next() * 3.2, y + next() * 1.5 - 0.7);
      c.stroke();
    }
  }
  ctx.save();
  ctx.globalAlpha = paper === "natural" ? 0.105 : 0.025;
  ctx.fillStyle = ctx.createPattern(fiberTile, "repeat")!;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}
export function drawArtwork(
  s: Sheet,
  p: Design,
  ink: HTMLCanvasElement | undefined,
  surface: HTMLCanvasElement,
  diagram: HTMLCanvasElement,
  whitePaper: string,
) {
  const D = s.radius * 2,
    H = s.corner?.height ?? D,
    size = surface.width,
    art = ink ? canvasOf(size, surface.height) : undefined;
  const h = ink ? (p.widthMm * ink.height) / ink.width : p.widthMm;
  const marks = placements(s, p, p.widthMm / h);
  if (ink) {
    const ctx = art!.getContext("2d")!;
    ctx.translate(size / 2, surface.height / 2);
    ctx.scale(size / D, surface.height / H);
    function paint(rLo: number, rHi: number, scale: number) {
      ctx.save();
      if (rLo || rHi < Infinity) {
        ctx.beginPath();
        ctx.arc(0, 0, rHi === Infinity ? D * 8 : rHi, 0, tau);
        if (rLo) ctx.arc(0, 0, rLo, 0, tau, true);
        ctx.clip("evenodd");
      }
      for (const m of marks) {
        const dist = Math.hypot(m.x, m.y),
          extent = Math.hypot(p.widthMm * scale, h * scale) / 2;
        if (dist + extent < rLo || dist - extent > rHi) continue;
        ctx.save();
        ctx.translate(m.x, m.y);
        if (scale !== 1) {
          const tangent = Math.atan2(m.x, -m.y);
          ctx.rotate(tangent);
          ctx.scale(scale, 1);
          ctx.rotate(-tangent);
        }
        ctx.rotate(m.angle);
        ctx.drawImage(
          tinted(ink!, p, whitePaper),
          -p.widthMm / 2,
          -h / 2,
          p.widthMm,
          h,
        );
        ctx.restore();
      }
      ctx.restore();
    }
    if (p.compensate) {
      paint(0, s.base, 1);
      for (let j = 0; j < 20; j++) {
        const low = s.base + ((s.wall - s.base) * j) / 20,
          high = s.base + ((s.wall - s.base) * (j + 1)) / 20;
        paint(low, high, 1 / ratio(s, (low + high) / 2));
      }
      paint(s.wall, Infinity, 1);
    } else paint(0, Infinity, 1);
  }
  const sc = surface.getContext("2d")!;
  sc.clearRect(0, 0, size, surface.height);
  sc.fillStyle = p.background;
  sc.fillRect(0, 0, size, surface.height);
  if (art) sc.drawImage(art, 0, 0);
  const paperWidth = Math.ceil((D * 300) / 25.4);
  sc.save();
  sc.scale(size / paperWidth, size / paperWidth);
  drawFibers(sc, paperWidth, (surface.height * paperWidth) / size, p.basePaper);
  sc.restore();
  const dc = diagram.getContext("2d")!,
    w = diagram.width,
    drawD = D + 10,
    k = w / drawD;
  dc.clearRect(0, 0, w, w);
  dc.fillStyle = "#fff";
  dc.fillRect(0, 0, w, w);
  dc.save();
  dc.translate(w / 2, w / 2);
  dc.scale(k, k);
  dc.save();
  if (s.corner) path(dc, s.corner.bands[3]!);
  else arc(dc, s.radius);
  dc.clip();
  dc.drawImage(surface, -D / 2, -H / 2, D, H);
  if (s.corner) {
    dc.fillStyle = p.background;
    for (const poly of s.corner.folds) {
      path(dc, poly);
      dc.fill();
    }
  }
  dc.restore();
  guide(dc, s);
  dc.restore();
  if (!art) return { coverage: inkCoverage(s, []), count: 0, maxStretch: 1 };
  // 用实际不透明墨迹面积估算被褶遮住的比例，透明底不计入分母。
  const mask = canvasOf(150),
    mc = mask.getContext("2d", { willReadFrequently: true })!;
  mc.drawImage(art, 0, 0, 150, 150);
  const pixels = mc.getImageData(0, 0, 150, 150).data;
  let maxStretch = 1;
  function* points() {
    for (let i = 3; i < pixels.length; i += 4) {
      const a = pixels[i]!;
      if (!a) continue;
      const j = (i - 3) / 4;
      const x = (((j % 150) + 0.5) / 150 - 0.5) * D,
        y = ((Math.floor(j / 150) + 0.5) / 150 - 0.5) * H;
      if (p.compensate) {
        const r = Math.hypot(x, y);
        if (r > s.base && r <= s.wall)
          maxStretch = Math.max(maxStretch, 1 / ratio(s, r));
      }
      yield { x, y, weight: a / 255 };
    }
  }
  const info = inkCoverage(s, points());
  if (
    ink &&
    !s.corner &&
    marks.some(
      (m) => Math.hypot(m.x, m.y) - Math.hypot(p.widthMm, h) / 2 > s.radius,
    )
  )
    info.unsafe = true;
  return { coverage: info, count: marks.length, maxStretch };
}
export function flatProof(
  diagram: HTMLCanvasElement,
  description: string,
  legend: string,
) {
  const out = canvasOf(1100, 1220),
    c = out.getContext("2d")!;
  c.fillStyle = "white";
  c.fillRect(0, 0, out.width, out.height);
  c.drawImage(diagram, 30, 24, 1040, 1040);
  c.fillStyle = "#36291f";
  c.font = "26px Arial, sans-serif";
  c.fillText(description, 40, 1100, 1020);
  c.font = "20px Arial,sans-serif";
  c.fillText(legend, 40, 1150, 1020);
  return out;
}
export const toBlob = (c: HTMLCanvasElement, type = "image/png") =>
  new Promise<Blob>((ok, fail) =>
    c.toBlob((v) => (v ? ok(v) : fail(Error("image"))), type, 0.87),
  );
