/** Inspect the bytes delivered to the viewer, including the meshopt post-filters. */
import { readFileSync } from "node:fs";
import { MeshoptDecoder } from "meshoptimizer/decoder";

interface Compression {
  byteOffset?: number;
  byteLength: number;
  byteStride: number;
  count: number;
  mode: string;
  filter?: string;
}
interface Primitive {
  indices: number;
  attributes: Record<string, number>;
  material: number;
}
interface Document {
  scenes: { nodes: number[] }[];
  scene?: number;
  extensionsRequired: string[];
  bufferViews: {
    byteOffset?: number;
    byteLength: number;
    extensions?: { EXT_meshopt_compression: Compression };
  }[];
  accessors: {
    bufferView: number;
    byteOffset?: number;
    componentType: number;
    count: number;
    type: string;
  }[];
  nodes: {
    name: string;
    mesh?: number;
    children?: number[];
    translation?: number[];
    rotation?: number[];
    scale?: number[];
    matrix?: number[];
    extras?: { surface: string; uvLayout: string };
  }[];
  meshes: { name: string; primitives: Primitive[] }[];
  images: { bufferView: number; mimeType: string }[];
  materials: {
    name: string;
    normalTexture?: { texCoord: number; scale?: number };
    pbrMetallicRoughness: {
      baseColorFactor?: number[];
      roughnessFactor?: number;
      metallicFactor?: number;
    };
    extensions?: {
      KHR_materials_transmission?: { transmissionFactor?: number };
      KHR_materials_clearcoat?: {
        clearcoatFactor?: number;
        clearcoatRoughnessFactor?: number;
      };
    };
  }[];
}
type IndexArray = Uint16Array | Uint32Array;
export interface Surface {
  name: string;
  material: number;
  positions: Float32Array;
  normals: Float32Array;
  print: Float32Array;
  detail: Float32Array;
  tangents: Float32Array;
  indices: IndexArray;
}
export async function readModel(path: string) {
  await MeshoptDecoder.ready;
  const glb = readFileSync(path);
  if (
    glb.toString("ascii", 0, 4) !== "glTF" ||
    glb.readUInt32LE(8) !== glb.length
  )
    throw Error("Invalid GLB: " + path);
  const len = glb.readUInt32LE(12),
    gltf: Document = JSON.parse(glb.toString("utf8", 20, 20 + len)),
    bin = glb.subarray(28 + len);
  function buffer(index: number) {
    const a = gltf.accessors[index];
    const view = gltf.bufferViews[a.bufferView],
      x = view.extensions?.EXT_meshopt_compression;
    if (!x) throw Error("Missing compressed accessor");
    const bytes = new Uint8Array(x.count * x.byteStride),
      start = x.byteOffset ?? 0;
    MeshoptDecoder.decodeGltfBuffer(
      bytes,
      x.count,
      x.byteStride,
      bin.subarray(start, start + x.byteLength),
      x.mode,
      x.filter,
    );
    return bytes.buffer;
  }
  const surfaces = new Map<string, Surface>();
  for (const mesh of gltf.meshes) {
    const prim = mesh.primitives[0];
    const floats = (name: string) => {
      const index = prim.attributes[name];
      return index === undefined
        ? new Float32Array()
        : new Float32Array(buffer(index));
    };
    const ind = buffer(prim.indices);
    surfaces.set(mesh.name, {
      name: mesh.name,
      material: prim.material,
      positions: floats("POSITION"),
      normals: floats("NORMAL"),
      print: floats("TEXCOORD_0"),
      detail: floats("TEXCOORD_1"),
      tangents: floats("TANGENT"),
      indices:
        gltf.accessors[prim.indices].componentType === 5125
          ? new Uint32Array(ind)
          : new Uint16Array(ind),
    });
  }
  const images = gltf.images.map((image) => {
    const v = gltf.bufferViews[image.bufferView],
      start = v.byteOffset ?? 0;
    return bin.subarray(start, start + v.byteLength);
  });
  return { gltf, surfaces, images, bytes: glb.length };
}

export function bounds(p: Float32Array, atHeight?: number) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    if (atHeight !== undefined && Math.abs(p[i + 1] - atHeight) > 0.000001)
      continue;
    for (let j = 0; j < 3; j++) {
      lo[j] = Math.min(lo[j], p[i + j]);
      hi[j] = Math.max(hi[j], p[i + j]);
    }
  }
  return {
    width: (hi[0] - lo[0]) * 1000,
    depth: (hi[2] - lo[2]) * 1000,
    top: hi[1] * 1000,
  };
}

/** 在俯视投影中，用两条直边与 45° 对角支撑线之差 (2 − √2)R 反算四处外圆角。 */
export function cornerRadiiMm(surface: Surface, atHeight?: number) {
  const p = surface.positions;
  return [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ].map(([sx, sz]) => {
    let sideX = -Infinity,
      sideZ = -Infinity,
      diagonal = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      if (atHeight !== undefined && Math.abs(p[i + 1] - atHeight) > 1e-6)
        continue;
      const x = sx * p[i],
        z = sz * p[i + 2];
      sideX = Math.max(sideX, x);
      sideZ = Math.max(sideZ, z);
      diagonal = Math.max(diagonal, x + z);
    }
    return ((sideX + sideZ - diagonal) * 1000) / (2 - Math.SQRT2);
  });
}

/** 方杯角折会顶起卷口。沿整个弯角量外沿，避免只量到正对 45° 的凸点。 */
export function pressedRimCorners(surface: Surface, nominalMm: number) {
  const p = surface.positions;
  const { width, depth } = bounds(p);
  return [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ].map(([sx, sz]) => {
    const radii = Array<number>(45).fill(Infinity);
    const peaks = new Set<number>();
    for (let i = 0; i < p.length; i += 3) {
      const dx = width / 2 - sx * p[i] * 1000;
      const dz = depth / 2 - sz * p[i + 2] * 1000;
      if (dx >= nominalMm || dz >= nominalMm) continue;
      // 从该点到两条直边的距离反算相切圆。每两度只留最外层，防止把内卷层算进去。
      const r = dx + dz + Math.sqrt(2 * Math.max(0, dx * dz));
      const a = Math.atan2(r - dz, r - dx);
      const sector = Math.floor((a * 90) / Math.PI);
      if (sector >= 0 && sector < radii.length)
        radii[sector] = Math.min(radii[sector], r);
      const x = nominalMm - dx,
        z = nominalMm - dz;
      if (Math.hypot(x, z) > nominalMm + 0.12)
        peaks.add(Math.round((Math.atan2(z, x) * 180) / Math.PI));
    }
    const angles = [...peaks].sort((a, b) => a - b);
    return {
      radius: radii.sort((a, b) => a - b)[22],
      coverage: radii.filter(Number.isFinite).length,
      bumps: angles.filter((v, i) => i === 0 || v - angles[i - 1] > 2).length,
    };
  });
}

/** 水平面切过两侧三角形，检查内衬是否穿出印刷外壁。封闭网格也可能局部穿插。 */
export function wallCrossingsAtHeight(
  exterior: Surface,
  lining: Surface,
  height: number,
) {
  type Point = [number, number];
  function cuts(surface: Surface) {
    const { positions: p, indices } = surface;
    const segments: [Point, Point][] = [];
    for (let i = 0; i < indices.length; i += 3) {
      const points: Point[] = [];
      for (let j = 0; j < 3; j++) {
        const a = 3 * indices[i + j],
          b = 3 * indices[i + ((j + 1) % 3)];
        if (p[a + 1] > height === p[b + 1] > height) continue;
        const t = (height - p[a + 1]) / (p[b + 1] - p[a + 1]);
        points.push([
          p[a] + t * (p[b] - p[a]),
          p[a + 2] + t * (p[b + 2] - p[a + 2]),
        ]);
      }
      if (points.length === 2) segments.push([points[0], points[1]]);
    }
    return segments;
  }
  function side(a: Point, b: Point, p: Point) {
    return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  }
  // 共用的卷管接线会切出同一个端点。按网格焊接精度排除数值舍入导致的接触。
  function across(a: Point, b: Point, c: Point, d: Point, tolerance: number) {
    const x = side(a, b, c),
      y = side(a, b, d);
    return (
      (x > tolerance && y < -tolerance) || (y > tolerance && x < -tolerance)
    );
  }
  const outer = cuts(exterior),
    inner = cuts(lining);
  if (!outer.length || !inner.length)
    throw new Error("Wall section misses the paper");
  let crossings = 0;
  for (const [a, b] of outer) {
    const tolerance = 1e-7 * Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (const [c, d] of inner)
      if (
        across(a, b, c, d, tolerance) &&
        across(c, d, a, b, 1e-7 * Math.hypot(d[0] - c[0], d[1] - c[1]))
      )
        crossings++;
  }
  return crossings;
}
const pointKey = (p: Float32Array, i: number) =>
  [p[i], p[i + 1], p[i + 2]].map((x) => Math.round(x * 1e7)).join("/");
/** Count physical edge uses after welding the render-only seams for normals and UVs. */
export function edgeUses(surfaces: Surface[]) {
  const counts = new Map<string, number>();
  for (const { positions, indices } of surfaces) {
    const keys: string[] = [];
    for (let p = 0; p < positions.length; p += 3)
      keys.push(pointKey(positions, p));
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [
        keys[indices[t]],
        keys[indices[t + 1]],
        keys[indices[t + 2]],
      ];
      if (a === b || b === c || a === c) continue;
      for (const [l, r] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        const key = l < r ? l + "|" + r : r + "|" + l;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
  }
  return counts;
}
/** At a constant wall height follow the actual triangle edges, including backward Z-fold travel. */
export function foldedSection(
  surface: Surface,
  height: number,
  centerX = 0,
  centerZ = centerX,
) {
  const { positions: p, indices } = surface;
  const levels = new Set<number>();
  for (let i = 1; i < p.length; i += 3) levels.add(p[i]);
  const y = [...levels].sort(
    (a, b) => Math.abs(a - height) - Math.abs(b - height),
  )[0];
  const graph = new Map<string, Set<string>>(),
    points = new Map<string, [number, number]>();
  for (let i = 0; i < indices.length; i += 3)
    for (let j = 0; j < 3; j++) {
      const a = indices[i + j] * 3,
        b = indices[i + ((j + 1) % 3)] * 3;
      if (p[a + 1] !== y || p[b + 1] !== y) continue;
      const ak = pointKey(p, a),
        bk = pointKey(p, b);
      if (ak === bk) continue;
      if (!graph.has(ak)) graph.set(ak, new Set());
      if (!graph.has(bk)) graph.set(bk, new Set());
      graph.get(ak)!.add(bk);
      graph.get(bk)!.add(ak);
      points.set(ak, [p[a], p[a + 2]]);
      points.set(bk, [p[b], p[b + 2]]);
    }
  const first = graph.keys().next().value;
  if (!first || [...graph.values()].some((n) => n.size !== 2))
    throw Error("Incomplete wall section");
  const increments: number[] = [],
    phases: number[] = [],
    outline: [number, number][] = [];
  let current = first,
    last = "";
  // 相对于当前圆角的圆心测量切向位移，平边沿其直线方向测量。
  const outside = (v: number, center: number) =>
    v - Math.max(-center, Math.min(center, v));
  do {
    const next = [...graph.get(current)!].find((k) => k !== last)!;
    const [x, z] = points.get(current)!,
      [nx, nz] = points.get(next)!;
    const rx = outside((x + nx) / 2, centerX),
      rz = outside((z + nz) / 2, centerZ);
    increments.push(((nz - z) * rx - (nx - x) * rz) / (rx * rx + rz * rz));
    phases.push(Math.atan2(z, x));
    outline.push([x, z]);
    last = current;
    current = next;
  } while (current !== first && increments.length <= graph.size);
  const direction = Math.sign(increments.reduce((a, b) => a + b, 0));
  const backwards = increments.map((v) => v * direction < -1e-6);
  const peaks = outline.flatMap((_, i) =>
    backwards[i] && !backwards[(i + phases.length - 1) % phases.length]
      ? [i]
      : [],
  );
  const crests = peaks.map((i) => phases[i]).sort((a, b) => a - b);
  const pitches = crests.map(
    (p, i) =>
      (((crests[(i + 1) % crests.length] - p + 2 * Math.PI) % (2 * Math.PI)) *
        180) /
      Math.PI,
  );
  const corners = [0, 0, 0, 0];
  let flatFolds = 0;
  let clockwiseFolds = 0;
  const foldDepthsMm: number[] = [];
  if (centerX && centerZ) {
    for (const index of peaks) {
      const [x, z] = outline[index];
      if (Math.abs(x) <= centerX || Math.abs(z) <= centerZ) {
        flatFolds++;
        continue;
      }
      corners[(x < 0 ? 1 : 0) + (z < 0 ? 2 : 0)]++;
      let end = (index + 1) % outline.length;
      while (end !== index && backwards[end]) end = (end + 1) % outline.length;
      const [ex, ez] = outline[end];
      const ax = outside(x, centerX),
        az = outside(z, centerZ);
      const bx = outside(ex, centerX),
        bz = outside(ez, centerZ);
      // 通过回折的角平分线量同一条径向线上最外层、最内层的间距，消除圆角自身的曲率。
      const originX = Math.sign(x) * centerX,
        originZ = Math.sign(z) * centerZ;
      const dx = ax / Math.hypot(ax, az) + bx / Math.hypot(bx, bz);
      const dz = az / Math.hypot(ax, az) + bz / Math.hypot(bx, bz);
      const length = Math.hypot(dx, dz);
      const hits: number[] = [];
      for (let i = 0; i < outline.length; i++) {
        const [x0, z0] = outline[i],
          [x1, z1] = outline[(i + 1) % outline.length];
        const a = (x0 - originX) * dz - (z0 - originZ) * dx;
        const b = (x1 - originX) * dz - (z1 - originZ) * dx;
        if (a > 0 === b > 0) continue;
        const t = a / (a - b);
        const radius =
          ((x0 - originX + t * (x1 - x0)) * dx +
            (z0 - originZ + t * (z1 - z0)) * dz) /
          length;
        if (radius > 0) hits.push(radius);
      }
      if (hits.length >= 3)
        foldDepthsMm.push((Math.max(...hits) - Math.min(...hits)) * 1000);
      // 从靠内的折谷指向外层折峰；俯视 glTF 时，+X 向右、+Z 向下。
      const cross = ax * bz - az * bx;
      if ((Math.hypot(ax, az) < Math.hypot(bx, bz) ? cross : -cross) > 0)
        clockwiseFolds++;
    }
  }
  return {
    heightMm: y * 1000,
    corners,
    flatFolds,
    clockwiseFolds,
    foldDepthsMm,
    folds: crests.length,
    minPitch: Math.min(...pitches),
    maxPitch: Math.max(...pitches),
  };
}
/** Intersect a radial half-plane with the exported roll; measure its tube separately from lip waviness. */
export function rimSection(s: Surface, angle: number) {
  const ca = Math.cos(angle),
    sa = Math.sin(angle),
    p = s.positions,
    idx = s.indices;
  let minR = Infinity,
    maxR = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  const segments: number[][] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const cuts: number[] = [];
    for (let j = 0; j < 3; j++) {
      const a = idx[t + j] * 3,
        b = idx[t + ((j + 1) % 3)] * 3;
      const da = p[a] * sa - p[a + 2] * ca,
        db = p[b] * sa - p[b + 2] * ca;
      if (da > 0 === db > 0) continue;
      const f = da / (da - db);
      const x = p[a] + f * (p[b] - p[a]),
        z = p[a + 2] + f * (p[b + 2] - p[a + 2]);
      const r = x * ca + z * sa,
        y = p[a + 1] + f * (p[b + 1] - p[a + 1]);
      if (r <= 0) continue;
      minR = Math.min(minR, r);
      maxR = Math.max(maxR, r);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      cuts.push(r, y);
    }
    if (cuts.length === 4) segments.push(cuts);
  }
  const level = (minY + maxY) / 2,
    crossings = new Set<number>();
  for (const [r, y, r2, y2] of segments)
    if (y > level !== y2 > level)
      crossings.add(
        Math.round((r + ((r2 - r) * (level - y)) / (y2 - y)) * 1e7),
      );
  return {
    width: (maxR - minR) * 1000,
    thickness: (maxY - minY) * 1000,
    top: maxY * 1000,
    layers: crossings.size,
  };
}
