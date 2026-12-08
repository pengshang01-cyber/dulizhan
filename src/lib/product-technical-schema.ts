import { z } from "astro/zod";

const text = z.string().min(1);
const id = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const bilingual = z.strictObject({ en: text, zh: text.optional() });
const positive = z.number().positive();
const nonNegative = z.number().nonnegative();
const quantity = z.number().int().nonnegative();

function fact<T extends z.ZodType>(value: T) {
  return z.discriminatedUnion("status", [
    z.strictObject({ status: z.literal("verified"), value, source: id }),
    z.strictObject({
      status: z.literal("missing"),
      value: z.null(),
      note: text.optional(),
    }),
    z.strictObject({
      status: z.literal("pending"),
      value: z.null(),
      note: text.optional(),
    }),
  ]);
}

const measurement = fact(positive);
const radius = fact(nonNegative);
const geometry = z.strictObject({
  baseDiameterMm: measurement.optional(),
  topDiameterMm: measurement.optional(),
  baseLengthMm: measurement.optional(),
  baseWidthMm: measurement.optional(),
  topLengthMm: measurement.optional(),
  topWidthMm: measurement.optional(),
  heightMm: measurement.optional(),
  lengthMm: measurement.optional(),
  widthMm: measurement.optional(),
  baseCornerRadiusMm: radius.optional(),
  topCornerRadiusMm: radius.optional(),
});

const carton = z.strictObject({
  sides: z.tuple([positive, positive, positive]),
  unit: fact(z.enum(["mm", "cm", "m"])),
});

const packageOption = z.strictObject({
  method: fact(bilingual),
  cartonLoading: fact(bilingual),
  carton: fact(carton),
});

const part = z.strictObject({
  geometry,
  pleatCount: fact(quantity),
  pleatsPerCorner: fact(z.number().int().positive()).optional(),
  pleatDirectionTopView: fact(
    z.enum(["clockwise", "counterclockwise"]),
  ).optional(),
  rimWidthMm: measurement,
  rimThicknessMm: measurement,
  paperThicknessMm: measurement,
  grammageGsm: measurement,
  unitWeightG: measurement,
  material: fact(bilingual),
  coating: fact(bilingual),
  packaging: fact(z.array(packageOption).min(1)),
});

const shape = z.enum([
  "round-rolled-rim",
  "square-rolled-rim",
  "rectangular-rolled-rim",
  "paper-liner",
  "box",
  "sheet",
  "board",
  "complex",
]);

const photoNumber = z.enum([
  "01",
  "02",
  "03",
  "04",
  "05",
  "06",
  "07",
  "08",
  "09",
  "10",
  "11",
  "12",
]);
const photo = z.strictObject({
  number: photoNumber,
  angle: z.enum([
    "front",
    "side",
    "top",
    "bottom",
    "three-quarter",
    "interior",
    "detail",
    "scale",
    "stack",
    "packaging",
    "color-range",
    "rotation",
  ]),
  files: fact(z.array(text).min(1)),
});

const rotationFrame = z
  .string()
  .regex(/^\/product-media\/[a-z0-9-]+\/rotation\/\d{2}\.webp$/);

const displayColor = z.strictObject({
  hex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  reference: text,
});

// 照片定标所得的外圆角只服务于外观模型，和 geometry 中工厂实测的半径分开。
const photoRadius = z.strictObject({
  value: positive,
  rangeMm: z.tuple([positive, positive]),
  source: id,
});

// 工厂的模具与用纸依据按规格登记。原片外接尺寸不足以推导成杯半径或可用的印刷展开图。
const straightMidpoints = z.strictObject({
  squareSide: measurement.optional(),
  longSide: measurement.optional(),
  shortSide: measurement.optional(),
});
const forming = z.strictObject({
  samplesSharingMold: fact(z.array(id).min(2)),
  paperStocks: fact(z.array(z.enum(["natural", "white"])).min(1)),
  printSide: fact(z.enum(["outside", "inside"])),
  outerCutBoundsMm: fact(z.strictObject({ length: positive, width: positive })),
  rimPaperAtStraightMm: straightMidpoints.optional(),
  outerWallAtStraightMm: straightMidpoints.optional(),
  wallPaperAtStraightMm: straightMidpoints.optional(),
  betweenRimStartsMm: straightMidpoints.optional(),
  unrolledCutSpanMm: straightMidpoints.optional(),
});

const circleBlank = z.strictObject({
  variant: id,
  shape: z.literal("circle"),
  diameterMm: measurement,
  sectorStartsTurns: z.array(z.number().min(0).lt(1)).min(1),
  zonesMm: z.strictObject({
    bottomEnd: positive,
    wallEnd: positive,
    rimEnd: positive,
  }),
  printSide: z.strictObject({
    value: z.enum(["outside", "inside"]),
    status: z.enum(["pending", "confirmed"]),
  }),
  margins: z.strictObject({
    bleedMm: nonNegative,
    safetyMm: nonNegative,
    status: z.enum(["pending", "confirmed"]),
  }),
});

// 原始刀模以左上为毫米坐标原点，保留贝塞尔转接和刀口短直段。
const xy = z.number();
const dieCommand = z.union([
  z.tuple([z.literal("M"), xy, xy]),
  z.tuple([z.literal("L"), xy, xy]),
  z.tuple([z.literal("C"), xy, xy, xy, xy, xy, xy]),
  z.tuple([z.literal("Z")]),
]);
const cornerBlank = z.strictObject({
  variant: id,
  shape: z.enum(["rounded-square", "rounded-rectangle"]),
  lengthMm: measurement,
  widthMm: measurement,
  cutPathMm: z.array(dieCommand).min(5),
  printSide: fact(z.enum(["outside", "inside"])),
  registrationStatus: z.enum(["pending", "verified"]),
  previewLayout: z.literal("keep-measured-lengths").optional(),
  registrationSource: id.optional(),
});
export type CornerBlank = z.infer<typeof cornerBlank>;

export const productTechnicalSchema = z.strictObject({
  $schema: z.literal("./schema.json"),
  version: z.literal(1),
  slug: id,
  shape,
  additionalBlanks: z
    .array(
      z.strictObject({
        size: id,
        diameterMm: fact(positive),
        zonesStatus: z.literal("pending"),
      }),
    )
    .optional(),
  blank: z.discriminatedUnion("shape", [circleBlank, cornerBlank]).optional(),
  basePaper: z
    .strictObject({ white: displayColor, natural: displayColor, note: text })
    .optional(),
  whiteInk: fact(z.boolean()).optional(),
  photographedVariant: fact(id),
  modelAppearance: z
    .strictObject({
      sampleColor: bilingual,
      note: text,
      // 缺少可定标轮廓的端面沿用已有外观比例；可量的端面使用下面带来源的毫米值。
      topCornerFraction: z.number().min(0).max(0.5).optional(),
      baseCornerFraction: z.number().min(0).max(0.5).optional(),
      cornerRadiusMm: z
        .strictObject({ top: photoRadius, base: photoRadius.optional() })
        .optional(),
    })
    .optional(),
  variants: z
    .array(
      z.strictObject({
        id,
        label: bilingual,
        body: part,
        forming: forming.optional(),
        hasLid: fact(z.boolean()),
        lid: part.nullable(),
        seatedHeightMm: measurement.optional(),
      }),
    )
    .min(1),
  colors: z.array(
    z.strictObject({
      name: fact(bilingual),
      code: fact(text),
      hex: fact(z.string().regex(/^#[0-9a-fA-F]{6}$/)),
      display: displayColor.optional(),
      liningDisplay: displayColor.optional(),
    }),
  ),
  printAreas: z.array(
    z.strictObject({
      part: z.enum(["body", "base", "interior", "lid"]),
      available: fact(z.boolean()),
      maxColors: fact(quantity),
      bleedMm: fact(nonNegative),
      safeMarginMm: fact(nonNegative),
    }),
  ),
  photos: z.array(photo).length(12),
  rotation: fact(z.array(rotationFrame).length(24)),
  sources: z
    .array(
      z.strictObject({
        id,
        kind: z.enum(["measurement", "spec-sheet", "catalog", "site", "photo"]),
        reference: text,
      }),
    )
    .min(1),
});

export type ProductTechnicalSpec = z.infer<typeof productTechnicalSchema>;
export type TechnicalPart = ProductTechnicalSpec["variants"][number]["body"];

export function verifiedValue<T>(
  fact: { status: string; value: T | null } | undefined,
) {
  return fact?.status === "verified" ? (fact.value ?? undefined) : undefined;
}

export function parseProductTechnicalSpec(input: unknown) {
  const spec = productTechnicalSchema.parse(input);
  const sources = new Set(spec.sources.map(({ id }) => id));
  const ids = new Set(spec.variants.map(({ id }) => id));
  const photographed = verifiedValue(spec.photographedVariant);
  const frames = verifiedValue(spec.rotation);
  const photoRadii = spec.modelAppearance?.cornerRadiusMm;
  if (photoRadii) {
    for (const entry of Object.values(photoRadii)) {
      const [min, max] = entry.rangeMm;
      if (
        entry.value < min ||
        entry.value > max ||
        !spec.sources.some((s) => s.id === entry.source && s.kind === "photo")
      )
        throw new Error("外观圆角必须有照片来源且落在量测范围内：" + spec.slug);
    }
  }
  for (const { body } of spec.variants) {
    const perCorner = verifiedValue(body.pleatsPerCorner);
    if (
      perCorner !== undefined &&
      verifiedValue(body.pleatCount) !== 4 * perCorner
    )
      throw new Error("四角的压褶数与总褶数不符：" + spec.slug);
  }
  if (spec.blank?.shape === "circle") {
    const b = spec.blank,
      v = spec.variants.find((v) => v.id === b.variant);
    const g = v?.body.geometry,
      rb = (verifiedValue(g?.baseDiameterMm) ?? 0) / 2;
    const rt = (verifiedValue(g?.topDiameterMm) ?? 0) / 2,
      height = verifiedValue(g?.heightMm) ?? 0;
    const outer = (verifiedValue(b.diameterMm) ?? 0) / 2;
    if (
      !v ||
      b.sectorStartsTurns.length !== verifiedValue(v.body.pleatCount) ||
      b.sectorStartsTurns[0] !== 0 ||
      b.sectorStartsTurns.some((x, i, a) => i > 0 && x <= a[i - 1]!) ||
      !rb ||
      !rt ||
      !height ||
      spec.shape !== "round-rolled-rim" ||
      Math.abs(b.zonesMm.bottomEnd - rb) > 0.001 ||
      Math.abs(b.zonesMm.wallEnd - rb - Math.hypot(height, rt - rb)) > 0.001 ||
      Math.abs(b.zonesMm.rimEnd - outer) > 0.001 ||
      outer <= b.zonesMm.wallEnd ||
      b.margins.safetyMm >= outer ||
      b.margins.bleedMm > outer
    )
      throw new Error("原料纸片与规格分区不符：" + spec.slug);
  } else if (spec.blank) {
    const b = spec.blank;
    const v = spec.variants.find(({ id }) => id === b.variant);
    const reference = verifiedValue(v?.forming?.outerCutBoundsMm);
    const length = verifiedValue(b.lengthMm);
    const width = verifiedValue(b.widthMm);
    const path = b.cutPathMm;
    if (b.previewLayout === "keep-measured-lengths") {
      const straightSides =
        b.shape === "rounded-square"
          ? (["squareSide"] as const)
          : (["longSide", "shortSide"] as const);
      if (
        straightSides.some(
          (side) =>
            !verifiedValue(v?.forming?.outerWallAtStraightMm?.[side]) ||
            !verifiedValue(v?.forming?.rimPaperAtStraightMm?.[side]),
        )
      ) {
        throw new Error("手量效果图缺少杯壁或卷边尺寸：" + spec.slug);
      }
    }
    const starts = path.filter(([op]) => op === "M").length;
    const closes = path.filter(([op]) => op === "Z").length;
    if (
      b.registrationStatus === "verified" &&
      !spec.sources.some(
        (s) => s.id === b.registrationSource && s.kind === "measurement",
      )
    ) {
      throw new Error("整杯走纸配准须有工厂实测来源：" + spec.slug);
    }
    if (
      !reference ||
      !length ||
      !width ||
      length !== reference.length ||
      width !== reference.width ||
      (b.shape === "rounded-square"
        ? spec.shape !== "square-rolled-rim" || length !== width
        : spec.shape !== "rectangular-rolled-rim" || length <= width) ||
      verifiedValue(b.printSide) !== verifiedValue(v?.forming?.printSide) ||
      path[0]?.[0] !== "M" ||
      path.at(-1)?.[0] !== "Z" ||
      starts !== 1 ||
      closes !== 1
    ) {
      throw new Error("裁切轮廓与规格资料不一致：" + spec.slug);
    }
  }
  if (
    sources.size !== spec.sources.length ||
    ids.size !== spec.variants.length ||
    new Set(spec.photos.map(({ number }) => number)).size !== 12 ||
    (photographed && !ids.has(photographed)) ||
    (frames && new Set(frames).size !== frames.length)
  )
    throw new Error("产品技术资料引用或编号重复：" + spec.slug);

  function validateSources(value: unknown): void {
    if (Array.isArray(value)) {
      value.forEach(validateSources);
    } else if (value && typeof value === "object") {
      if (
        "status" in value &&
        value.status === "verified" &&
        (!("source" in value) ||
          typeof value.source !== "string" ||
          !sources.has(value.source))
      )
        throw new Error("产品技术资料缺少核实来源：" + spec.slug);
      Object.values(value).forEach(validateSources);
    }
  }
  validateSources(spec);
  return spec;
}
