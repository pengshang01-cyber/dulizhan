import { z } from "astro/zod";
import {
  localizedText,
  optionalLocalizedText,
  optionalMeasurement,
  paperWeight,
} from "./content-fields.ts";

const unit = z.preprocess(
  (value) => (value === "" || value === null ? undefined : value),
  z.enum(["mm", "cm", "m"]).optional(),
);
const sharedText = z.preprocess(
  (value) => value ?? undefined,
  z.string().trim().optional(),
);
const dimensions = z.object({
  shape: z.enum(["round", "rectangular", "sheet", "roll", "shaped"]).optional(),
  diameterMm: optionalMeasurement,
  baseDiameterMm: optionalMeasurement,
  topDiameterMm: optionalMeasurement,
  baseLengthMm: optionalMeasurement,
  baseWidthMm: optionalMeasurement,
  approxTop: optionalLocalizedText,
  topLengthMm: optionalMeasurement,
  topWidthMm: optionalMeasurement,
  length: optionalMeasurement,
  width: optionalMeasurement,
  lengthUnit: unit,
  widthUnit: unit,
  heightMm: optionalMeasurement,
  lowHeightMm: optionalMeasurement,
  highHeightMm: optionalMeasurement,
  topWideMm: optionalMeasurement,
  topNarrowMm: optionalMeasurement,
  specification: optionalLocalizedText,
});

const packageFields = z.object({
  packaging: optionalLocalizedText,
  cartonLoading: optionalLocalizedText,
  packWeight: sharedText,
  packSize: sharedText,
  cartonWeight: sharedText,
  cartonSpec: sharedText,
});

const itemFields = dimensions.extend({
  thickness: optionalLocalizedText,
  material: optionalLocalizedText,
  paperWeight: z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    paperWeight.optional(),
  ),
  unitWeight: sharedText,
  packages: z.array(packageFields).optional(),
});

export const productSizeFields = itemFields.extend({
  name: localizedText,
  draft: z.boolean().optional(),
  moq: optionalLocalizedText,
  hasLid: z.boolean().optional(),
  lid: z.preprocess(
    (value) =>
      value == null ||
      (typeof value === "object" &&
        !Array.isArray(value) &&
        Object.keys(value).length === 0)
        ? undefined
        : value,
    itemFields.optional(),
  ),
});

// 录入的数据保留全部规格。网页和目录共用这个筛选，模型按规格名排除同一行。
export function listedSizes(sizes: z.infer<typeof productSizeFields>[]) {
  return {
    sizes: sizes.filter((size) => !size.draft),
    hiddenSizeNames: sizes
      .filter((size) => size.draft)
      .map((size) => size.name.en),
  };
}

export const colorFields = localizedText.extend({
  swatch: z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    z
      .string()
      .regex(/^#[a-f0-9]{6}$/i)
      .optional(),
  ),
});
