import { confirmedLocalized, t, type Locale } from "../i18n/utils.ts";
import { readingOrder } from "../i18n/locales.ts";
import type { ProductData } from "./products";

export type GuideSource = Pick<ProductData, "slug" | "category" | "sizes">;
type Size = GuideSource["sizes"][number];
const labels = {
  base: "products.baseDiameter",
  top: "measure.innerDiameter",
  height: "products.height",
  flat: "measure.flatModel",
  lowHeight: "products.lowHeight",
  highHeight: "products.highHeight",
  baseLength: "measure.baseLength",
  baseWidth: "measure.baseWidth",
  topLength: "measure.topLength",
  topWidth: "measure.topWidth",
  length: "products.length",
  width: "products.width",
  diameter: "products.diameter",
  span: "measure.span",
} as const;
export type Mark = keyof typeof labels;
const round = ["base", "top", "height"] as const;
const box = [
  "baseLength",
  "baseWidth",
  "topLength",
  "topWidth",
  "height",
] as const;
const flat = ["length", "width"] as const;
const kinds = {
  cup: round,
  bowl: round,
  dish: round,
  liner: ["flat", "base", "height"],
  petal: ["base", "top", "lowHeight", "highHeight"],
  rectangle: box,
  square: box,
  box,
  polygon: box,
  sheet: flat,
  board: flat,
  roundBoard: ["diameter"],
  roll: ["width", "length"],
  roundLid: ["diameter", "height"],
  rectLid: ["length", "width", "height"],
  hex: ["span", "height"],
} as const;
export type DiagramKind = keyof typeof kinds;

// 按产品和数据字段选量法。不能用型号或模型的估算值补空白。
export function diagramKind({
  slug,
  category,
  sizes,
}: GuideSource): DiagramKind {
  const group = category.replace(/\.json$/, "");
  const s = sizes[0];
  if (s?.shape === "roll") return "roll";
  if (group === "cake-boards")
    return s?.shape === "round" || slug === "scalloped-cake-boards"
      ? "roundBoard"
      : "board";
  if (s?.shape === "sheet") return "sheet";
  if (slug.endsWith("-lids") && !slug.endsWith("-with-lids"))
    return s?.shape === "round" ? "roundLid" : "rectLid";
  if (slug === "hexagonal-baking-cups") return "hex";
  if (slug === "octagonal-paper-bowls") return "polygon";
  if (slug === "round-paper-bowls") return "bowl";
  if (group === "cake-boxes") return "box";
  if (/tulip|flame|flower-shaped|lotus|crown/.test(slug)) return "petal";
  if (s?.shape === "rectangular" || s?.baseLengthMm || s?.length)
    return slug.includes("square") ? "square" : "rectangle";
  if (group === "cupcake-liners") return "liner";
  if (
    /pizza-pans|round-baking-trays|round-rolled-rim-trays|air-fryer/.test(slug)
  )
    return "dish";
  return "cup";
}

const numberOf = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined;
type Unit = "mm" | "cm" | "m";
type Value = { value: number; unit: Unit };
function value(v: unknown, unit: Unit = "mm"): Value | undefined {
  const n = numberOf(v);
  return n ? { value: n, unit } : undefined;
}
export function namedSheetSize(size: Size) {
  const name = size.name.en.replaceAll(" ", "");
  if (size.shape === "roll") {
    const m = /^(\d+(?:\.\d+)?)(mm|cm)×(\d+(?:\.\d+)?)m$/i.exec(name);
    if (m)
      return {
        width: value(Number(m[1]), m[2]!.toLowerCase() as Unit),
        length: value(Number(m[3]), "m"),
      };
  }
  if (size.shape === "sheet") {
    const m = /^(\d+(?:\.\d+)?)[x×](\d+(?:\.\d+)?)(mm|cm)$/i.exec(name);
    if (m)
      return {
        length: value(Number(m[1]), m[3]!.toLowerCase() as Unit),
        width: value(Number(m[2]), m[3]!.toLowerCase() as Unit),
      };
  }
}
function flatDiameter(s: Size) {
  const text = s.name.zh ?? "";
  if (!/展开规格|压平直径/.test(text)) return;
  const m = /(\d+(?:\.\d+)?)\s*(cm|厘米|mm|毫米)/.exec(text);
  if (m) return value(Number(m[1]), /cm|厘米/.test(m[2]!) ? "cm" : "mm");
}
// 只有这两款分开确认了凹处和尖角的高度，其他款没分清就不写数。
const splitHeights = new Set(["tulip-baking-cups", "crown-baking-cups"]);
// 量过外沿的产品把数字另列，不能把外径当成内径，也不减去估计的卷边。
export const measuredOutside = (slug: string, s: Size) =>
  slug === "paper-sushi-boxes" ||
  (slug === "corrugated-cake-boxes" && s.name.en === "150×65×50 mm") ||
  (slug === "pet-coated-round-rolled-rim-baking-cups" &&
    s.name.en === "5039") ||
  slug === "pet-coated-square-rolled-rim-cups" ||
  slug === "pet-coated-rectangular-rolled-rim-cups";

export function dimensionsFor(
  slug: string,
  kind: DiagramKind,
  s: Size,
): Partial<Record<Mark, Value | undefined>> {
  const parsed = namedSheetSize(s);
  const length = value(s.length, s.lengthUnit) ?? parsed?.length,
    width = value(s.width, s.widthUnit) ?? parsed?.width;
  const outside = measuredOutside(slug, s);
  // 杯盒表的单组长宽按杯底读。平张和卷纸保留表中单位。旧照片估读的杯口不作为内径。
  const lid = kind === "rectLid";
  return {
    base: value(s.baseDiameterMm),
    top: outside ? undefined : value(s.topDiameterMm),
    baseLength: value(s.baseLengthMm) ?? length,
    baseWidth: value(s.baseWidthMm) ?? width,
    topLength: outside ? undefined : value(s.topLengthMm),
    topWidth: outside ? undefined : value(s.topWidthMm),
    diameter:
      value(s.diameterMm) ??
      (kind === "roundLid" ? value(s.baseDiameterMm) : undefined),
    length: lid ? (value(s.baseLengthMm) ?? length) : length,
    width: lid ? (value(s.baseWidthMm) ?? width) : width,
    height: value(s.heightMm),
    flat: flatDiameter(s),
    lowHeight: splitHeights.has(slug) ? value(s.lowHeightMm) : undefined,
    highHeight: splitHeights.has(slug) ? value(s.highHeightMm) : undefined,
    span: value(s.baseWidthMm),
  };
}
const badges = "ABCDE";
export function guideFor(p: GuideSource) {
  const kind = diagramKind(p);
  const marks = kinds[kind].map((key, index) => ({
    key,
    label: labels[key],
    badge: badges[index]!,
  }));
  return {
    kind,
    marks,
    paperSide: p.slug === "tulip-baking-cups",
    outsideOnly: p.slug === "paper-sushi-boxes",
    opening: marks.some(({ key }) => key === "top" || key === "topLength"),
  };
}
export type Guide = ReturnType<typeof guideFor>;

const display = (v: Value, locale?: Locale) => {
  if (v.unit === "cm" && locale === "zh") return v.value + " 厘米";
  if (v.unit === "cm" && locale === "zh-hant") return v.value + " 公分";
  return v.value + " " + v.unit;
};
export function guideRows(p: GuideSource, locale: Locale) {
  const guide = guideFor(p),
    ask = t("products.pleaseInquire", locale);
  const rows = p.sizes.map((s) => {
    const dims = dimensionsFor(p.slug, guide.kind, s);
    const cells: Record<string, string> = {};
    for (const { key } of guide.marks) {
      const dim = dims[key];
      cells[key] = !dim
        ? ask
        : guide.paperSide && (key === "lowHeight" || key === "highHeight")
          ? t("measure.approx", locale, { value: display(dim) })
          : display(dim, key === "flat" ? locale : undefined);
    }
    if (guide.kind === "petal" && dims.height)
      cells.height = display(dims.height);
    if (measuredOutside(p.slug, s)) {
      if (s.topDiameterMm) cells.outside = String(s.topDiameterMm) + " mm";
      else if (s.topLengthMm && s.topWidthMm)
        cells.outside = s.topLengthMm + " × " + s.topWidthMm + " mm";
    }
    return cells;
  });
  return { guide, rows };
}

function range(items: (Value | undefined)[]) {
  const defined = items.filter((it): it is Value => !!it);
  if (
    !defined.length ||
    defined.length !== items.length ||
    !defined.every((x) => x.unit === defined[0]?.unit)
  )
    return;
  const numbers = defined.map((x) => x.value);
  const a = Math.min(...numbers),
    b = Math.max(...numbers);
  return {
    text: (a === b ? String(a) : a + "–" + b) + " " + defined[0]!.unit,
    variable: a !== b,
  };
}

export function cardDimensions(p: GuideSource, locale: Locale) {
  const g = guideFor(p),
    total = p.sizes.length;
  const rows = p.sizes.map((s) => dimensionsFor(p.slug, g.kind, s));
  const options = g.marks.flatMap((mark) => {
    const r = range(rows.map((row) => row[mark.key]));
    return r ? [{ ...r, label: t(mark.label, locale) }] : [];
  });
  if (g.outsideOnly) {
    const length = range(p.sizes.map((s) => value(s.topLengthMm)));
    const width = range(p.sizes.map((s) => value(s.topWidthMm)));
    if (length && width)
      options.push({
        label: t("measure.outsideRect", locale),
        text: length.text + " × " + width.text,
        variable: length.variable || width.variable,
      });
  }
  const pieces: string[] = [];
  if (total > 1) {
    const best = g.paperSide ? undefined : options.find((v) => v.variable);
    if (best) pieces.push(best.label + " " + best.text);
    else {
      // 有些款只有规格代号，代号不能写成毫米。
      const codes = p.sizes.map((s) => Number(s.name.en.split(" · ")[0]));
      if (
        codes.every((n) => n > 0 && Number.isFinite(n)) &&
        Math.min(...codes) !== Math.max(...codes)
      )
        pieces.push(
          t("products.size", locale) +
            " " +
            Math.min(...codes) +
            "–" +
            Math.max(...codes),
        );
      else if (options[0])
        pieces.push(options[0].label + " " + options[0].text);
    }
    pieces.push(t("measure.count", locale, { count: total }));
  } else {
    const named = confirmedLocalized(p.sizes[0]?.name, locale);
    const code = p.sizes[0]?.name.en ?? "";
    if (named && (!options.length || /^\d+(?:\.\d+)?(?: in)?$/.test(code)))
      pieces.push(t("products.size", locale) + " " + named);
    if (options.length)
      pieces.push(...options.map((v) => v.label + " " + v.text));
    else if (!named || !/\d/.test(named))
      pieces.push(t("products.pleaseInquire", locale));
  }
  return readingOrder(pieces.join(" · "), locale);
}
