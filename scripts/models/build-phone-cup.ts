import { readFile, writeFile } from "node:fs/promises";
import { MeshoptDecoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { compressModel } from "../blender/compress.ts";

type View = {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  extensions?: {
    EXT_meshopt_compression?: {
      count: number;
      byteStride: number;
      byteOffset: number;
      byteLength: number;
      mode: string;
      filter?: string;
    };
  };
};
type Accessor = {
  bufferView: number;
  componentType: number;
  count: number;
  type: string;
  min?: number[];
  max?: number[];
};
type Asset = {
  bufferViews: View[];
  accessors: Accessor[];
  meshes: {
    name: string;
    primitives: { attributes: Record<string, number>; indices: number }[];
  }[];
  images: { bufferView: number }[];
  buffers: { byteLength: number }[];
};
// Derive only the phone preview from the approved 5039. Keep all surfaces, both
// paper coordinates, normals, tangent handedness and clearcoat materials.
const source = new URL(
  "../../public/models/pet-coated-round-rolled-rim-baking-cups/5039.glb",
  import.meta.url,
);
const original = await readFile(source);
const length = original.readUInt32LE(12);
const json: Asset = JSON.parse(original.toString("utf8", 20, 20 + length));
const bin = original.subarray(28 + length);
await Promise.all([MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const views = json.bufferViews.map((v) => {
  const ext = v.extensions?.EXT_meshopt_compression;
  if (!ext)
    return bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
  const out = Buffer.alloc(ext.count * ext.byteStride);
  MeshoptDecoder.decodeGltfBuffer(
    out,
    ext.count,
    ext.byteStride,
    bin.subarray(ext.byteOffset, ext.byteOffset + ext.byteLength),
    ext.mode,
    ext.filter,
  );
  return out;
});
const widths: Record<string, number> = { VEC2: 2, VEC3: 3, VEC4: 4 };
let triangleCount = 0;
for (const mesh of json.meshes) {
  for (const primitive of mesh.primitives) {
    const index = json.accessors[primitive.indices]!;
    const indexBytes = views[index.bufferView]!;
    const idx =
      index.componentType === 5123
        ? Uint32Array.from(
            new Uint16Array(
              indexBytes.buffer,
              indexBytes.byteOffset,
              index.count,
            ),
          )
        : new Uint32Array(
            indexBytes.buffer,
            indexBytes.byteOffset,
            index.count,
          );
    const pos = json.accessors[primitive.attributes.POSITION!]!;
    const pv = views[pos.bufferView]!;
    const positions = new Float32Array(pv.buffer, pv.byteOffset, pos.count * 3);
    // Keep UV seams and limit positional error. The back of the folded paper is
    // still present; no welding across seams, no removal of complete surfaces.
    const target = mesh.name.endsWith(".Rim")
      ? 0.13
      : mesh.name.endsWith(".Interior")
        ? 0.36
        : 0.5;
    const [result] = MeshoptSimplifier.simplify(
      idx,
      positions,
      3,
      Math.max(3, 3 * Math.floor((idx.length * target) / 3)),
      0.003,
    );
    const used = Array.from(new Set(result));
    const map = new Map(used.map((old, i) => [old, i]));
    const compact = Uint16Array.from(result, (v) => map.get(v)!);
    if (used.length > 65535) throw Error("Unexpected index size");
    views[index.bufferView] = Buffer.from(compact.buffer);
    index.count = result.length;
    index.componentType = 5123;
    if (index.max) index.max = [used.length - 1];
    if (index.min) index.min = [0];
    triangleCount += result.length / 3;
    for (const id of Object.values(primitive.attributes)) {
      const a = json.accessors[id]!;
      const width = widths[a.type]!;
      if (a.componentType !== 5126 || !width)
        throw Error("Unexpected attribute");
      const data = views[a.bufferView]!;
      const values = new Float32Array(
        data.buffer,
        data.byteOffset,
        a.count * width,
      );
      const kept = new Float32Array(used.length * width);
      for (let n = 0; n < used.length; n++)
        kept.set(
          values.subarray(used[n]! * width, (used[n]! + 1) * width),
          n * width,
        );
      if (a.min && a.max) {
        for (let k = 0; k < width; k++) {
          let lo = Infinity,
            hi = -Infinity;
          for (let n = k; n < kept.length; n += width) {
            lo = Math.min(lo, kept[n]!);
            hi = Math.max(hi, kept[n]!);
          }
          a.min[k] = lo;
          a.max[k] = hi;
        }
      }
      views[a.bufferView] = Buffer.from(kept.buffer);
      a.count = used.length;
    }
  }
}
const normal = json.images[0]!.bufferView;
views[normal] = await sharp(views[normal]!)
  .resize(320, 320)
  .png({ compressionLevel: 9 })
  .toBuffer();
const padded = (n: number) => Math.ceil(n / 4) * 4;
let size = 0;
const chunks: Buffer[] = [];
json.bufferViews.forEach((v, i) => {
  const bytes = views[i]!;
  delete v.extensions;
  Object.assign(v, { buffer: 0, byteOffset: size, byteLength: bytes.length });
  size += padded(bytes.length);
  chunks.push(bytes, Buffer.alloc(padded(bytes.length) - bytes.length));
});
json.buffers = [{ byteLength: size }];
const doc = Buffer.from(JSON.stringify(json));
const start = 20 + padded(doc.length);
const raw = Buffer.alloc(start + 8 + size);
raw.write("glTF");
raw.writeUInt32LE(2, 4);
raw.writeUInt32LE(raw.length, 8);
raw.writeUInt32LE(start - 20, 12);
raw.write("JSON", 16);
raw.fill(32, 20, start);
doc.copy(raw, 20);
raw.writeUInt32LE(size, start);
raw.write("BIN\0", start + 4);
Buffer.concat(chunks).copy(raw, start + 8);
const encoded = await compressModel(raw);
if (encoded.byteLength > 800000)
  throw Error("Phone model exceeds 800 KB: " + encoded.byteLength);
await writeFile(new URL("5039-phone.glb", source), encoded);
console.log(
  "5039 phone preview: " +
    triangleCount +
    " triangles, " +
    encoded.byteLength +
    " bytes",
);
