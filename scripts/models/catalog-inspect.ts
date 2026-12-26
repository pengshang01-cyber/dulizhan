import { readFile } from "node:fs/promises";
import { MeshoptDecoder } from "meshoptimizer/decoder";
type RecordGeometry = {
  modelLevel: string;
  url: string;
  modelMm: {
    baseX: number;
    baseY: number;
    topX: number;
    topY: number;
    height: number;
  };
  listedMm: Record<string, number>;
  topIncludesFlaps?: boolean;
  topIncludesRim?: boolean;
  pleatPlan?: { group: string };
  photoModel?: { listedPlane?: string };
  factoryPhoto?: { listedPlane?: string; shape?: string };
  rimMm?: number;
  rimWaves?: { count: number };
};
type Doc = {
  bufferViews: {
    extensions: {
      EXT_meshopt_compression: {
        byteOffset: number;
        byteLength: number;
        byteStride: number;
        count: number;
        mode: string;
        filter?: string;
      };
    };
  }[];
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  accessors: { bufferView: number }[];
};
export async function readCatalogPositions(url: string) {
  await MeshoptDecoder.ready;
  const buf = await readFile("public" + url),
    len = buf.readUInt32LE(12),
    obj: Doc = JSON.parse(buf.toString("utf8", 20, 20 + len)),
    bin = buf.subarray(28 + len);
  const positions = new Set(
    obj.meshes.flatMap((mesh) =>
      mesh.primitives.map((p) => p.attributes.POSITION),
    ),
  );
  const points: number[][] = [];
  for (const i of positions) {
    const b =
        obj.bufferViews[obj.accessors[i]!.bufferView]!.extensions
          .EXT_meshopt_compression,
      target = new Uint8Array(b.count * b.byteStride);
    MeshoptDecoder.decodeGltfBuffer(
      target,
      b.count,
      b.byteStride,
      bin.subarray(b.byteOffset, b.byteOffset + b.byteLength),
      b.mode,
      b.filter,
    );
    const coords = new Float32Array(target.buffer);
    for (let i = 0; i < coords.length; i += 3)
      points.push([
        coords[i]! * 1000,
        coords[i + 1]! * 1000,
        coords[i + 2]! * 1000,
      ]);
  }
  return points;
}

export async function standardErrors(v: RecordGeometry) {
  const points = await readCatalogPositions(v.url);
  function bounds(pts: number[][], axis: number) {
    let min = Infinity,
      max = -Infinity;
    for (const p of pts) {
      min = Math.min(min, p[axis]!);
      max = Math.max(max, p[axis]!);
    }
    return { min, max };
  }
  const span = (pts: number[][], axis: number) => {
    const { min, max } = bounds(pts, axis);
    return max - min;
  };
  const { min: low, max: high } = bounds(points, 1);
  // 波浪口、卷口或向外翻折的盒口，最宽处会略低于最高点。
  // 折角上的鼓包会抬高最高点。标明口径包含卷边的方杯，量整圈卷管的外缘。
  const mouthDepth =
    v.factoryPhoto?.shape === "square-fold"
      ? (v.rimMm ?? 0) * (v.topIncludesRim ? 1 : 0.5) + 0.01
      : v.pleatPlan || v.rimWaves || v.topIncludesFlaps || v.topIncludesRim
        ? (high - low) * 0.15
        : 0.01;
  const base = points.filter((p) => p[1]! <= low + 0.01),
    top = points.filter((p) => p[1]! >= high - mouthDepth);
  const d = v.listedMm,
    checked: [number | undefined, number][] = [
      [d.baseDiameter ?? d.baseLength, span(base, 0)],
      [d.baseDiameter ?? d.baseWidth, span(base, 2)],
      [d.topDiameter ?? d.topLength, span(top, 0)],
      [d.topDiameter ?? d.topWidth, span(top, 2)],
      [
        d.length,
        span(
          (v.photoModel?.listedPlane ?? v.factoryPhoto?.listedPlane) === "base"
            ? base
            : points,
          0,
        ),
      ],
      [
        d.width,
        span(
          (v.photoModel?.listedPlane ?? v.factoryPhoto?.listedPlane) === "base"
            ? base
            : points,
          2,
        ),
      ],
      [d.height, high - low],
    ];
  const errors = checked.flatMap(([expected, actual]) =>
    expected === undefined ? [] : [Math.abs(expected - actual)],
  );
  if (!errors.length) throw Error("标准模型缺少可核对的工厂尺寸：" + v.url);
  return Math.max(...errors);
}
