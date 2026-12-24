import { describe, expect, it } from "vitest";
import mushroom from "../content/products/mushroom-baking-cups.json";
import dessert from "../content/products/paper-dessert-cups.json";
import { lidPhotosByCup } from "./product-photo";

describe("每种颜色对应的带盖图", () => {
  for (const product of [mushroom, dessert]) {
    it(product.title.zh + " 按链接名配对，调换顺序也不串色", () => {
      const views = product.images
        .map(({ image, viewId, lidView }) => ({
          image: { src: image },
          viewId,
          lidView: lidView as "with-lid" | "without-lid" | undefined,
        }))
        .reverse();
      const pairs = lidPhotosByCup(views);
      const styles = product.styleGallery.styles;
      expect(pairs.size).toBe(styles.length);
      for (const style of styles) {
        const cup = views.find((v) => v.image.src === style.image);
        const lid = views.find((v) => v.viewId === cup?.viewId + "-with-lid");
        expect(cup?.lidView).toBe("without-lid");
        expect(lid?.lidView).toBe("with-lid");
        expect(pairs.get(style.image)).toEqual(lid?.image);
      }
      if (product.slug === mushroom.slug) {
        for (const [color, number] of [
          ["棕色", "60"],
          ["浅蓝绿色", "74"],
        ]) {
          const cup = styles.find((item) => item.name.zh === color)!;
          expect(pairs.get(cup.image)?.src).toContain("-m57-" + number + "-");
        }
      }
    });
  }
  it("缺少同色盖图时不借用其他颜色", () => {
    expect(
      lidPhotosByCup([
        { image: { src: "a" }, viewId: "pink", lidView: "without-lid" },
        { image: { src: "b" }, viewId: "red-with-lid", lidView: "with-lid" },
      ]).size,
    ).toBe(0);
  });
});
