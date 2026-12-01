import {
  CUP,
  SIZE,
  printSizes,
  isPrintProduct,
  type PrintProduct,
} from "./print-products.ts";
export { CUP, SIZE };
export type Point = [number, number];
export interface Corners {
  width: number;
  height: number;
  bands: Point[][];
  folds: Point[][];
  wallX: number;
  wallY: number;
}
export const modes = [
  "wall",
  "base",
  "wrap",
  "vertical",
  "diagonal",
  "free",
] as const;
export type Layout = (typeof modes)[number];
export type Side = "outside" | "inside";
export interface Sheet {
  corner?: Corners;
  base: number;
  mouth: number;
  wall: number;
  radius: number;
  sectors: number[];
  bleed: number;
  safe: number;
  side: Side;
  sidePending: boolean;
  marginsPending: boolean;
}
export interface Artwork {
  name: string;
  sha256: string;
}
export interface Design {
  version: 2;
  product: PrintProduct;
  variant: string;
  basePaper: "white" | "natural";
  whiteInk: boolean;
  format: string | null;
  page: number | null;
  renderDpi: number | null;
  printSide: Side;
  layout: Layout;
  widthMm: number;
  rotationDeg: number;
  spacingMm: number;
  offsetXmm: number;
  offsetYmm: number;
  count: number | null;
  diagonalDeg: number;
  background: string;
  colorMode: "original" | "mono";
  ink: string;
  compensate: boolean;
  removeWhite: boolean;
  logo: Artwork | null;
  production: Artwork | null;
}
export function layoutFields({
  layout,
  count,
}: Pick<Design, "layout" | "count">) {
  return {
    count: layout === "wrap" || layout === "vertical" || layout === "diagonal",
    spacing:
      layout === "diagonal" ||
      (layout === "vertical" && count !== 1) ||
      (layout === "wrap" && count === null),
    diagonal: layout === "diagonal",
  };
}
export function newDesign(
  side: Side,
  background: string,
  product: PrintProduct = CUP,
): Design {
  return {
    version: 2,
    product,
    variant: printSizes[product],
    basePaper: "white",
    whiteInk: false,
    format: null,
    page: null,
    renderDpi: null,
    printSide: side,
    layout: "wall",
    widthMm: 18,
    rotationDeg: 0,
    spacingMm: 4,
    offsetXmm: 0,
    offsetYmm: 0,
    count: null,
    diagonalDeg: 30,
    background,
    colorMode: "original",
    ink: "#54392c",
    compensate: false,
    removeWhite: false,
    logo: null,
    production: null,
  };
}
const bounded = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const isHex = (v: unknown) =>
  typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
function artwork(v: unknown) {
  if (v === null) return true;
  if (!v || typeof v !== "object") return false;
  const a = v as Artwork;
  return (
    Object.keys(a).length === 2 &&
    validFileName(a.name) &&
    typeof a.sha256 === "string" &&
    /^[0-9a-f]{64}$/.test(a.sha256)
  );
}
export function validFileName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !!value.trim() &&
    value.length <= 160 &&
    !/[\\/]/.test(value) &&
    Array.from(value).every(
      (c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127,
    )
  );
}
export function parseDesign(input: unknown): Design {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw Error("design");
  const raw = input as Record<string, unknown>;
  const legacy =
    raw.version === 1 && raw.product === CUP && raw.variant === SIZE;
  const p = (legacy
    ? {
        ...newDesign("outside", "#f0ece2"),
        ...raw,
        version: 2,
        basePaper: raw.background === "#bd8f69" ? "natural" : "white",
        format:
          ((raw.logo ?? raw.production) as Artwork | null)?.name
            .split(".")
            .pop()
            ?.toLowerCase() ?? null,
      }
    : raw) as unknown as Design;
  const limit =
    p.product === CUP
      ? 143
      : p.product === "pet-coated-square-rolled-rim-cups"
        ? 161
        : 192;
  if (
    p.version !== 2 ||
    !isPrintProduct(p.product) ||
    p.variant !== printSizes[p.product] ||
    !["white", "natural"].includes(p.basePaper) ||
    typeof p.whiteInk !== "boolean" ||
    !(
      p.format === null ||
      ["png", "jpg", "jpeg", "svg", "pdf", "ai", "eps", "psd", "cdr"].includes(
        p.format,
      )
    ) ||
    !(
      p.page === null ||
      (bounded(p.page, 1, 1000000) && Number.isInteger(p.page))
    ) ||
    !(p.renderDpi === null || bounded(p.renderDpi, 0.01, 1000000)) ||
    !["outside", "inside"].includes(p.printSide) ||
    !modes.includes(p.layout) ||
    !bounded(p.widthMm, 2, limit) ||
    !bounded(p.rotationDeg, -180, 180) ||
    !bounded(p.spacingMm, 0, 100) ||
    !bounded(p.offsetXmm, -limit, limit) ||
    !bounded(p.offsetYmm, -limit, limit) ||
    !bounded(p.diagonalDeg, 15, 60) ||
    !(
      p.count === null ||
      (bounded(p.count, 1, 240) && Number.isInteger(p.count))
    ) ||
    !isHex(p.background) ||
    !isHex(p.ink) ||
    !["original", "mono"].includes(p.colorMode) ||
    typeof p.compensate !== "boolean" ||
    typeof p.removeWhite !== "boolean" ||
    !artwork(p.logo) ||
    !artwork(p.production)
  )
    throw Error("design");
  const result = newDesign(p.printSide, p.background, p.product);
  if (Object.keys(input).some((k) => !Object.hasOwn(result, k)))
    throw Error("design");
  for (const key of Object.keys(result) as (keyof Design)[])
    Object.assign(result, { [key]: p[key] });
  if (result.basePaper === "white") result.whiteInk = false;
  if (result.product !== CUP) result.compensate = false;
  return result;
}
export const tau = 2 * Math.PI;
const clamp = (v: number, min: number, max: number) =>
  Math.max(min, Math.min(max, v));
export function formedRadius(s: Sheet, r: number) {
  if (r <= s.base) return r;
  return (
    s.base + (s.mouth - s.base) * clamp((r - s.base) / (s.wall - s.base), 0, 1)
  );
}
export function ratio(s: Sheet, r: number) {
  return r > 0 ? formedRadius(s, r) / r : 1;
}
export function hiddenPerPleat(s: Sheet, r: number) {
  return (tau * (r - formedRadius(s, r))) / s.sectors.length;
}
export function hiddenBand(s: Sheet, r: number, i: number): [number, number] {
  const a = s.sectors[i]!,
    b = s.sectors[i + 1] ?? 1,
    k = ratio(s, r),
    excess = (1 - k) / s.sectors.length;
  const start = k * a + i * excess + 0.72 * k * (b - a);
  return [start, start + excess];
}
export function isHidden(s: Sheet, r: number, turn: number) {
  if (r <= s.base) return false;
  const angle = ((turn % 1) + 1) % 1;
  let lo = 0,
    hi = s.sectors.length;
  while (lo < hi) {
    const i = (lo + hi) >> 1,
      [a, b] = hiddenBand(s, r, i);
    if (angle < a) hi = i;
    else if (angle > b) lo = i + 1;
    else return true;
  }
  return false;
}
export interface Placement {
  x: number;
  y: number;
  angle: number;
}
export function placements(s: Sheet, p: Design, aspect: number): Placement[] {
  const h = p.widthMm / aspect,
    pitch = p.widthMm + p.spacingMm,
    line = Math.max(2, h + p.spacingMm);
  const middle = s.corner?.wallY ?? (s.base + s.wall) / 2,
    result: Placement[] = [];
  const add = (x: number, y: number, a = 0) =>
    result.push({
      x: x + p.offsetXmm,
      y: y + p.offsetYmm,
      angle: a + (p.rotationDeg * Math.PI) / 180,
    });
  if (p.layout === "wrap") {
    if (s.corner) {
      const { wallX: x, wallY: y } = s.corner;
      const perimeter = 4 * (x + y);
      const n = p.count ?? Math.max(1, Math.floor(perimeter / pitch));
      for (let i = 0; i < n; i++) {
        const d = ((perimeter * i) / n + x) % perimeter;
        if (d < 2 * x) add(d - x, -y);
        else if (d < 2 * x + 2 * y) add(x, d - 2 * x - y, Math.PI / 2);
        else if (d < 4 * x + 2 * y) add(3 * x + 2 * y - d, y, Math.PI);
        else add(-x, perimeter - y - d, -Math.PI / 2);
      }
      return result;
    }
    const n = p.count ?? Math.max(1, Math.floor((tau * middle) / pitch));
    for (let i = 0; i < n; i++) {
      const a = (tau * i) / n;
      add(middle * Math.sin(a), -middle * Math.cos(a), a);
    }
  } else if (p.layout === "vertical") {
    const n =
      p.count ??
      Math.max(1, Math.floor((s.wall - s.base + p.spacingMm) / line));
    for (let i = 0; i < n; i++) add(0, -middle + (i - (n - 1) / 2) * line);
  } else if (p.layout === "diagonal") {
    const angle = (p.diagonalDeg * Math.PI) / 180,
      cs = Math.cos(angle),
      sn = Math.sin(angle);
    const reach =
      (s.corner ? Math.hypot(s.corner.width, s.corner.height) / 2 : s.radius) +
      Math.hypot(p.widthMm, Math.min(h, 2 * s.radius)) / 2 +
      Math.hypot(p.offsetXmm, p.offsetYmm);
    for (let j = -Math.ceil(reach / line); j <= Math.ceil(reach / line); j++)
      for (
        let i = -Math.ceil(reach / pitch) - 1;
        i <= Math.ceil(reach / pitch) + 1;
        i++
      ) {
        const x = (i + (Math.abs(j) % 2) / 2) * pitch,
          y = j * line;
        if (Math.hypot(x, y) <= reach)
          add(x * cs - y * sn, x * sn + y * cs, angle);
      }
    if (p.count !== null)
      return result
        .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y))
        .slice(0, p.count);
  } else add(0, p.layout === "wall" ? -middle : 0);
  return result;
}
export function inkCoverage(
  s: Sheet,
  points: Iterable<{ x: number; y: number; weight: number }>,
) {
  let total = 0,
    hidden = 0,
    rim = 0,
    unsafe = 0,
    unknown = false;
  for (const { x, y, weight } of points) {
    const r = Math.hypot(x, y);
    total += weight;
    if (s.corner) {
      const [base, wall, paperRim, cut] = s.corner.bands;
      if (!inside(cut!, x, y)) {
        unsafe += weight;
        continue;
      }
      if (inside(base!, x, y)) continue;
      if (!inside(paperRim!, x, y)) rim += weight;
      else if (!inside(wall!, x, y)) unknown = true;
      if (!inside(paperRim!, x, y) && nearCut(cut!, x, y, s.safe))
        unsafe += weight;
      if (s.corner.folds.some((fold) => inside(fold, x, y))) hidden += weight;
      continue;
    }
    if (r > s.radius - s.safe) unsafe += weight;
    if (r > s.wall && r <= s.radius) rim += weight;
    if (r <= s.radius && isHidden(s, r, Math.atan2(x, -y) / tau))
      hidden += weight;
  }
  return {
    unknown,
    hidden: total ? hidden / total : 0,
    rim: rim > 0,
    unsafe: unsafe > 0,
  };
}
export function designAlerts(
  coverage: {
    hidden: number;
    rim: boolean;
    unsafe: boolean;
    unknown?: boolean;
  },
  width: number,
  dpi: number | null,
  corner = false,
) {
  return [
    coverage.rim && "rim",
    coverage.hidden > 0.2 && (corner ? "cornerFold" : "fold"),
    coverage.unknown && "unknownBand",
    coverage.unsafe && "safe",
    width < 10 && "small",
    dpi !== null && dpi < 300 && "dpi",
  ].filter((a): a is string => typeof a === "string");
}

export function inside(poly: Point[], x: number, y: number) {
  let result = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!,
      b = poly[j]!;
    if (
      a[1] > y !== b[1] > y &&
      x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]
    )
      result = !result;
  }
  return result;
}

function nearCut(poly: Point[], x: number, y: number, margin: number) {
  return poly.some(([ax, ay], i) => {
    const [bx, by] = poly[(i + 1) % poly.length]!,
      dx = bx - ax,
      dy = by - ay;
    const t = clamp(
      ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1),
      0,
      1,
    );
    return (ax + t * dx - x) ** 2 + (ay + t * dy - y) ** 2 < margin * margin;
  });
}
