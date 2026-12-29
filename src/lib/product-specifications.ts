import type { SiteConfig } from "../config/site";
import { confirmedLocalized, t, type Locale } from "../i18n/utils.ts";
import { confirmedText } from "./placeholders.ts";
import { guideRows, type GuideSource } from "./measurement-guide.ts";
import type { ProductData } from "./products";

const fieldLabels = [
  ["name", "products.size"],
  ["sizeMoq", "products.minimumOrder"],
  ["diameter", "products.diameter"],
  ["base", "products.baseDiameter"],
  ["top", "products.topDiameter"],
  ["baseDimensions", "products.baseDimensions"],
  ["topDimensions", "products.topDimensions"],
  ["approxTop", "products.approxTop"],
  ["overallDimensions", "products.overallDimensions"],
  ["width", "products.width"],
  ["length", "products.length"],
  ["height", "products.height"],
  ["lowHeight", "products.lowHeight"],
  ["highHeight", "products.highHeight"],
  ["topWide", "products.topWide"],
  ["topNarrow", "products.topNarrow"],
  ["material", "products.material"],
  ["paperWeight", "products.paperWeight"],
  ["thickness", "products.paperThickness"],
  ["unitWeight", "products.unitWeight"],
  ["lid", "products.companionLid"],
  ["specification", "products.sizeSpecification"],
] as const;
const packingLabels = [
  ["name", "products.size"],
  ["packaging", "products.packaging"],
  ["cartonLoading", "products.cartonLoading"],
  ["packWeight", "products.packWeight"],
  ["packSize", "products.packSize"],
  ["cartonWeight", "products.cartonWeight"],
  ["cartonSpec", "products.cartonSpecification"],
] as const;
type Specifications = Pick<
  ProductData,
  | "material"
  | "gsm"
  | "paperOptions"
  | "moq"
  | "customizable"
  | "packaging"
  | "cartonSpec"
  | "leadTime"
  | "sizes"
> &
  Partial<Pick<GuideSource, "slug" | "category">>;
type Size = Specifications["sizes"][number];
type Dimensions = Omit<Size, "name" | "hasLid" | "lid">;

const measurement = (value: number | string | undefined, unit = "mm") =>
  typeof value === "number" ? `${value} ${unit}` : confirmedText(value);

// 同一段说明可能涵盖在售和已下架的规格。先取网站原译文，再按在售规格显示。
export function listedProductNotes(
  product: Pick<
    ProductData,
    "buyerPoints" | "packagingDetails" | "sizes" | "hiddenSizeNames"
  >,
  locale: Locale,
) {
  const hidden = product.hiddenSizeNames;
  const buyerPoints = (product.buyerPoints ?? [])
    .map((point) => {
      const text = confirmedLocalized(point, locale);
      if (!hidden.length || !text) return text;
      const range = /^Height: (\d+(?:\.\d+)?–\d+(?:\.\d+)?) mm\.$/.exec(
        point.en,
      )?.[1];
      if (!range) return text;
      const heights = product.sizes.map((size) => size.heightMm);
      if (!heights.length || !heights.every((h) => typeof h === "number"))
        return;
      const min = Math.min(...heights);
      const max = Math.max(...heights);
      return text.replace(range, min === max ? String(min) : min + "–" + max);
    })
    .filter(Boolean);
  const packaging = confirmedLocalized(product.packagingDetails, locale);
  const packagingDetails = hidden.length
    ? packaging
        ?.split("\n")
        .filter((line) => !hidden.includes(line.split(" — ")[0]!.trim()))
        .join("\n")
    : packaging;
  return { buyerPoints, packagingDetails };
}

export function formatCartonDimensions(value: string | undefined) {
  const raw = confirmedText(value);
  if (!raw) return;
  const dimensions =
    /^(\d+(?:[.,]\d+)?)\s*[*×x]\s*(\d+(?:[.,]\d+)?)\s*[*×x]\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m|毫米|厘米|米)?$/i.exec(
      raw,
    );
  if (!dimensions) return;
  // 工厂箱规字段的缺省单位为厘米，显式单位按原值换算。
  const unit = dimensions[4]?.toLowerCase();
  const factor =
    unit === "mm" || unit === "毫米"
      ? 0.1
      : unit === "m" || unit === "米"
        ? 100
        : 1;
  const sides = dimensions
    .slice(1, 4)
    .map((side) =>
      Number((Number(side.replace(",", ".")) * factor).toPrecision(12)),
    );
  if (sides.every((side) => Number.isFinite(side) && side > 0))
    return sides.join(" × ") + " cm";
}

export function formatWeight(value: string | undefined) {
  const raw = confirmedText(value);
  if (!raw) return;
  const match = /^(\d+(?:[.,]\d+)?)\s*(kg|g|千克|公斤|克)$/i.exec(raw);
  if (!match || Number(match[1].replace(",", ".")) <= 0) return;
  const unit = /^(?:kg|公斤|千克)$/i.test(match[2]) ? "kg" : "g";
  return match[1].replace(",", ".") + " " + unit;
}

function pair(length?: number | string, width?: number | string, unit = "mm") {
  if (typeof length === "number" && typeof width === "number")
    return `${length} × ${width} ${unit}`;
}

export function dimensionCells(size: Dimensions, locale: Locale) {
  const weight = paperGrade(size.paperWeight, locale);
  const roll = size.shape === "roll";
  const sheet = size.shape === "sheet";
  const round = size.shape === "round";
  const rectangular = size.shape === "rectangular";
  const showPair = !round && !roll;
  const showDiameters = !rectangular && !sheet && !roll;
  return {
    diameter: showDiameters ? measurement(size.diameterMm) : undefined,
    base: showDiameters ? measurement(size.baseDiameterMm) : undefined,
    top: showDiameters ? measurement(size.topDiameterMm) : undefined,
    baseDimensions:
      showPair && !sheet
        ? pair(size.baseLengthMm, size.baseWidthMm)
        : undefined,
    topDimensions:
      showPair && !sheet ? pair(size.topLengthMm, size.topWidthMm) : undefined,
    approxTop: confirmedLocalized(size.approxTop, locale),
    overallDimensions:
      showPair && size.widthUnit === size.lengthUnit
        ? pair(size.length, size.width, size.lengthUnit)
        : undefined,
    width:
      !round && (roll || !size.length || size.widthUnit !== size.lengthUnit)
        ? measurement(size.width, size.widthUnit)
        : undefined,
    length:
      !round && (roll || !size.width || size.widthUnit !== size.lengthUnit)
        ? measurement(size.length, size.lengthUnit)
        : undefined,
    height: !sheet && !roll ? measurement(size.heightMm) : undefined,
    lowHeight: !sheet && !roll ? measurement(size.lowHeightMm) : undefined,
    highHeight: !sheet && !roll ? measurement(size.highHeightMm) : undefined,
    topWide: !sheet && !roll ? measurement(size.topWideMm) : undefined,
    topNarrow: !sheet && !roll ? measurement(size.topNarrowMm) : undefined,
    material: confirmedLocalized(size.material, locale),
    paperWeight: weight,
    thickness: confirmedLocalized(size.thickness, locale),
    unitWeight: formatWeight(size.unitWeight),
    specification: confirmedLocalized(size.specification, locale),
  };
}

export function paperGrade(value: unknown, locale: Locale) {
  const grade = confirmedText(value);
  return (
    grade &&
    t(
      grade.includes("/") ? "products.weightOptions" : "products.weightValue",
      locale,
      { value: grade },
    )
  );
}

function availableColumns(
  records: readonly Record<string, string | undefined>[],
  fields: readonly (readonly [string, string])[],
) {
  return fields.filter(([field]) => records.some((row) => row[field]));
}

export function productSpecifications(
  product: Specifications,
  defaults: Pick<SiteConfig, "stockMoq" | "customMoq" | "productionLeadTime">,
  locale: Locale,
  unconfirmedOrderTerms?: string,
) {
  const weight = paperGrade(product.gsm, locale);
  const rows = (
    [
      ["products.material", confirmedLocalized(product.material, locale)],
      [
        "products.paperWeight",
        weight ??
          product.paperOptions
            ?.map((option) =>
              [
                confirmedLocalized(option.material, locale),
                paperGrade(option.gsm, locale),
              ].join(" "),
            )
            .join(" · "),
      ],
      [
        "products.minimumOrder",
        confirmedLocalized(product.moq, locale) ??
          unconfirmedOrderTerms ??
          confirmedLocalized(
            product.customizable === true
              ? defaults.customMoq
              : defaults.stockMoq,
            locale,
          ),
      ],
      ["products.packaging", confirmedLocalized(product.packaging, locale)],
      [
        "products.cartonSpecification",
        formatCartonDimensions(confirmedLocalized(product.cartonSpec, locale)),
      ],
      [
        "products.leadTime",
        confirmedLocalized(product.leadTime, locale) ??
          confirmedLocalized(defaults.productionLeadTime, locale),
      ],
    ] as const
  ).flatMap(([label, value]) =>
    value ? [[t(label, locale), value] as const] : [],
  );
  const hasLids = product.sizes.some(
    ({ hasLid, lid }) => hasLid === true || (hasLid !== false && lid),
  );
  const sharedMaterial = confirmedLocalized(product.material, locale);
  const measured =
    product.slug && product.category
      ? guideRows(
          {
            slug: product.slug,
            category: product.category,
            sizes: product.sizes,
          },
          locale,
        )
      : undefined;
  const sizes = product.sizes
    .map((size, index) => {
      const cells = dimensionCells(size, locale);
      const name = confirmedLocalized(size.name, locale);
      return {
        name,
        sizeMoq: confirmedLocalized(size.moq, locale),
        ...cells,
        ...measured?.rows[index],
        material:
          cells.material === sharedMaterial ? undefined : cells.material,
        paperWeight:
          paperGrade(size.paperWeight, locale) === weight
            ? undefined
            : cells.paperWeight,
        lid:
          hasLids && (size.hasLid !== undefined || size.lid)
            ? t(
                size.hasLid === true || (size.hasLid !== false && size.lid)
                  ? "products.lidYes"
                  : "products.lidNo",
                locale,
              )
            : undefined,
      };
    })
    .filter((size) => Object.values(size).some(Boolean));
  const lids = product.sizes.flatMap(({ name, lid, hasLid }) =>
    lid && hasLid !== false
      ? [
          {
            name: confirmedLocalized(name, locale),
            ...dimensionCells(lid, locale),
          },
        ]
      : [],
  );
  const packages = product.sizes.flatMap(({ name, packages, lid, hasLid }) => {
    const label = confirmedLocalized(name, locale);
    return [
      ...(packages ?? []).map((pack) => ({ pack, name: label })),
      ...(hasLid === false ? [] : (lid?.packages ?? [])).map((pack) => ({
        pack,
        name: label
          ? t("products.lidFor", locale, { size: label })
          : t("products.companionLid", locale),
      })),
    ].map(({ pack, name }) => ({
      name,
      packaging: confirmedLocalized(pack.packaging, locale),
      cartonLoading: confirmedLocalized(pack.cartonLoading, locale),
      packWeight: formatWeight(pack.packWeight),
      packSize: confirmedText(pack.packSize),
      cartonWeight: formatWeight(pack.cartonWeight),
      cartonSpec: formatCartonDimensions(pack.cartonSpec),
    }));
  });
  const guide = measured?.guide;
  const columns: (readonly [string, string])[] = availableColumns(
    sizes,
    fieldLabels,
  );
  if (guide) {
    // 裸长宽或展开规格已拆开逐项写清。保留独立的型号、英寸及容量名称。
    const hasName = product.sizes.some(
      (s) =>
        confirmedText(s.name.en) &&
        !/^(?:[\d.]+\s*×\s*)+[\d.]+\s*(?:mm|cm)$/i.test(s.name.en) &&
        !/^[\d.]+ cm blank$/.test(s.name.en) &&
        !(guide.kind === "liner" && s.name.zh?.includes("压平直径")),
    );
    const detail = columns.filter(([key]) =>
      [
        "sizeMoq",
        "material",
        "paperWeight",
        "thickness",
        "unitWeight",
        "lid",
      ].includes(key),
    );
    columns.length = 0;
    if (hasName || guide.kind === "hex")
      columns.push(["name", "products.size"]);
    for (const mark of guide.marks) {
      if (
        measured.rows.some(
          (row) =>
            row[mark.key] &&
            row[mark.key] !== t("products.pleaseInquire", locale),
        )
      )
        columns.push([mark.key, mark.label]);
    }
    if (guide.kind === "petal" && sizes.some((row) => row.height))
      columns.push(["height", "measure.unsplit"]);
    if (measured.rows.some((row) => row.outside))
      columns.push([
        "outside",
        guide.kind === "cup" ? "measure.outsideRound" : "measure.outsideRect",
      ]);
    if (guide.kind === "rectangle" && sizes.some((row) => row.specification))
      columns.push(["specification", "products.sizeSpecification"]);
    columns.push(
      ...detail.filter(([key]) => !guide.paperSide || key !== "unitWeight"),
    );
  }
  return {
    rows,
    sizes,
    guide,
    columns,
    lids,
    lidColumns: availableColumns(
      lids,
      fieldLabels.filter(([field]) => field !== "lid" && field !== "sizeMoq"),
    ),
    packages,
    packageColumns: availableColumns(packages, packingLabels),
    hasLids,
  };
}
