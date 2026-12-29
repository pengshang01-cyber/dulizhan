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
  meshes: {
    primitives: {
      attributes: { POSITION: number };
      indices: number;
      material: number;
    }[];
  }[];
  materials: { name: string }[];
  accessors: { bufferView: number; componentType: number }[];
};
async function decodeCatalog(url: string) {
  await MeshoptDecoder.ready;
  const buf = await readFile("public" + url),
    len = buf.readUInt32LE(12),
    obj: Doc = JSON.parse(buf.toString("utf8", 20, 20 + len)),
    bin = buf.subarray(28 + len);
  function decode(i: number) {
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
    return target.buffer;
  }
  return { obj, decode };
}

export async function readCatalogPositions(url: string) {
  const { obj, decode } = await decodeCatalog(url);
  const positions = new Set(
    obj.meshes.flatMap((mesh) =>
      mesh.primitives.map((p) => p.attributes.POSITION),
    ),
  );
  const points: number[][] = [];
  for (const i of positions) {
    const coords = new Float32Array(decode(i));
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

// 沿同一高度的纸面走一整圈。纸叠回去时方向会折返，每段连续折返只记一道。
function countFoldsAt(
  points: Float32Array,
  indices: Uint16Array | Uint32Array,
  y: number,
) {
  const links = new Map<string, string[]>();
  const angles = new Map<string, number>();
  for (let i = 0; i < indices.length; i += 3) {
    const cut: string[] = [];
    for (let k = 0; k < 3; k++) {
      const a = indices[i + k]! * 3,
        b = indices[i + ((k + 1) % 3)]! * 3;
      const ya = points[a + 1]! * 1000,
        yb = points[b + 1]! * 1000;
      if (ya < y === yb < y) continue;
      const t = (y - ya) / (yb - ya);
      const coord = (axis: number) =>
        (points[a + axis]! * (1 - t) + points[b + axis]! * t) * 1000;
      const x = coord(0),
        z = coord(2);
      const key = Math.round(x * 1e6) + "," + Math.round(z * 1e6);
      angles.set(key, Math.atan2(z, x));
      cut.push(key);
    }
    if (cut.length !== 2 || cut[0] === cut[1]) continue;
    const a = cut[0]!,
      b = cut[1]!;
    for (const [from, to] of [
      [a, b],
      [b, a],
    ] as const) {
      if (!links.has(from)) links.set(from, []);
      links.get(from)!.push(to);
    }
  }
  const start = links.keys().next().value;
  if (!start) throw new Error("这一圈没有杯壁");
  let previous = "",
    current = start,
    winding = 0;
  const directions: number[] = [];
  const total = links.size;
  do {
    const near = links.get(current);
    if (near?.length !== 2) throw new Error("杯壁截面没有闭合");
    const next = near[0] === previous ? near[1]! : near[0]!;
    const delta = angles.get(next)! - angles.get(current)!;
    const arc = Math.atan2(Math.sin(delta), Math.cos(delta));
    winding += arc;
    if (Math.abs(arc) > 1e-7) directions.push(Math.sign(arc));
    previous = current;
    current = next;
    links.delete(previous);
  } while (current !== start);
  if (
    links.size ||
    total < 3 ||
    Math.abs(Math.abs(winding) - 2 * Math.PI) > 1e-6
  )
    throw new Error("杯壁截面应只有一个完整的圈");
  const normal = Math.sign(winding);
  return directions.filter(
    (sign, i) => sign !== normal && directions.at(i - 1) === normal,
  ).length;
}
export async function readRolledFolds(url: string, height: number) {
  const { obj, decode } = await decodeCatalog(url);
  const result: Record<string, number[]> = {};
  for (const mesh of obj.meshes)
    for (const pr of mesh.primitives) {
      const side = obj.materials[pr.material]!.name;
      if (side !== "inside" && side !== "outside")
        throw new Error("无法辨认杯壁内外");
      const coords = new Float32Array(decode(pr.attributes.POSITION));
      const buffer = decode(pr.indices);
      const type = obj.accessors[pr.indices]!.componentType;
      if (type !== 5125 && type !== 5123) throw new Error("不支持的三角面编号");
      const faces =
        type === 5125 ? new Uint32Array(buffer) : new Uint16Array(buffer);
      // 和看样时的复量高度一致，略微错开横向接缝。
      result[side] = [0.16, 0.33, 0.5, 0.67, 0.8].map((ratio) =>
        countFoldsAt(coords, faces, height * ratio + 0.0137),
      );
    }
  return result;
}
