import { describe, expect, it } from "vitest";
import { relatedProducts } from "./related-products";

function item(slug: string, category: string, shape: string, draft = false) {
  return { data: { slug, category, sizes: [{ shape }], draft } };
}

describe("related products", () => {
  it("lists category peers first, then matching shapes in catalogue order, up to four", () => {
    const current = item("cup", "cups", "round");
    const matches = [
      item("a", "other", "round"),
      item("b", "cups", "rectangular"),
      item("c", "cups", "round"),
      item("d", "other", "round"),
      item("e", "third", "round"),
    ];
    const result = relatedProducts(current, [
      current,
      item("hidden", "cups", "round", true),
      item("different", "other", "shaped"),
      ...matches,
    ]);
    expect(result.map(({ data }) => data.slug)).toEqual(["b", "c", "a", "d"]);
  });

  it("keeps boat-shaped products distinct from unrelated specialty shapes", () => {
    const current = item("boat-shaped-paper-tray", "trays", "shaped");
    const boat = item("pet-coated-boat-cup", "cups", "shaped");
    const leaf = item("pet-coated-leaf-cup", "cups", "shaped");
    expect(relatedProducts(current, [leaf, boat])).toEqual([boat]);
  });

  it("can compare a paper roll with flat sheets and omits unrelated products", () => {
    const roll = item("parchment-roll", "paper", "roll");
    const flat = item("flat-sheet", "liners", "sheet");
    expect(relatedProducts(roll, [item("cup", "cups", "round"), flat])).toEqual(
      [flat],
    );
  });
});
