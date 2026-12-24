export const CUP = "pet-coated-round-rolled-rim-baking-cups";
export const SQUARE = "pet-coated-square-rolled-rim-cups";
export const RECT = "pet-coated-rectangular-rolled-rim-cups";
export const SIZE = "5039";
export const PRINT_CATEGORY = "rolled-rim-baking-cups";
export const printSizes = {
  [CUP]: SIZE,
  [SQUARE]: "65x65x35",
  [RECT]: "80x40x40",
} as const;
export type PrintProduct = keyof typeof printSizes;
export const isPrintProduct = (s: string): s is PrintProduct =>
  Object.hasOwn(printSizes, s);
export function templateBase(product: PrintProduct, locale: string) {
  const key =
    product === CUP ? SIZE : product === SQUARE ? "square" : "rectangular";
  return (
    "/product-media/" +
    product +
    "/" +
    key +
    "-blank-" +
    (locale === "zh" ? "zh" : "en")
  );
}
