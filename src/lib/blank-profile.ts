import square from "../data/customizer/square.json" with { type: "json" };
import rectangular from "../data/customizer/rectangular.json" with { type: "json" };
import type { Sheet, Point } from "./blank-design.ts";
import {
  verifiedValue,
  type ProductTechnicalSpec,
} from "./product-technical-schema.ts";
export function sheetProfile(spec: ProductTechnicalSpec): Sheet {
  const b = spec.blank;
  if (!b) throw Error("该产品缺少原料纸片");
  if (b.shape !== "circle") {
    const source = b.shape === "rounded-square" ? square : rectangular;
    const decode = (line: string) =>
      line.split(" ").map((pair) => pair.split(",").map(Number) as Point);
    const bands = source.bands.map(decode),
      folds = source.folds.map(decode);
    const width = verifiedValue(b.lengthMm)!,
      height = verifiedValue(b.widthMm)!;
    // 轮廓是圆角矩形，直边端点已简化；中线与多边形边的交点给出直边正中位置。
    const mid = (ring: Point[], axis: 0 | 1) => {
      const other = axis === 0 ? 1 : 0;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!,
          b = ring[(i + 1) % ring.length]!;
        if (a[other] > 0 !== b[other] > 0)
          return Math.abs(
            a[axis] - (a[other] * (b[axis] - a[axis])) / (b[other] - a[other]),
          );
      }
      throw Error("纸片轮廓缺少直边");
    };
    const base = mid(bands[0]!, 1),
      wall = mid(bands[1]!, 1);
    return {
      corner: {
        width,
        height,
        bands,
        folds,
        wallX: (mid(bands[0]!, 0) + mid(bands[1]!, 0)) / 2,
        wallY: (base + wall) / 2,
      },
      base,
      wall,
      mouth: 0,
      radius: width / 2,
      sectors: [],
      bleed: 3,
      safe: 3,
      side: b.printSide.value ?? "outside",
      sidePending: b.printSide.status !== "verified",
      marginsPending: true,
    };
  }
  const body = spec.variants.find((v) => v.id === b.variant)!.body;
  return {
    radius: b.zonesMm.rimEnd,
    base: b.zonesMm.bottomEnd,
    wall: b.zonesMm.wallEnd,
    mouth: verifiedValue(body.geometry.topDiameterMm)! / 2,
    sectors: b.sectorStartsTurns,
    bleed: b.margins.bleedMm,
    safe: b.margins.safetyMm,
    side: b.printSide.value,
    sidePending: b.printSide.status === "pending",
    marginsPending: b.margins.status === "pending",
  };
}
