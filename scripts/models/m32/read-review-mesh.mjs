// Export actual triangles from the local GLB for review. Positions in the output
// use the Blender axes, in millimetres; the web GLB stores metres and Y is up.
import fs from "node:fs/promises";
import process from "node:process";
import { Buffer } from "node:buffer";
import { MeshoptDecoder } from "meshoptimizer/decoder";

const [, , input, output] = process.argv;
if (!input || !output)
  throw Error("Usage: node read-review-mesh.mjs model.glb mesh.json");
const bytes = await fs.readFile(input);
if (bytes.toString("ascii", 0, 4) !== "glTF" || bytes.readUInt32LE(4) !== 2)
  throw Error("Expected a glTF 2 binary");
const length = bytes.readUInt32LE(12);
const doc = JSON.parse(bytes.toString("utf8", 20, 20 + length));
const bin = bytes.subarray(28 + length);
const meshNodes = doc.nodes.filter((node) => node.mesh !== undefined);
if (
  meshNodes.length !== 1 ||
  meshNodes.some((n) => n.matrix || n.translation || n.rotation || n.scale)
)
  throw Error("Expected a single identity-transform catalog model");
await MeshoptDecoder.ready;

function accessor(id, components) {
  const a = doc.accessors[id];
  const view = doc.bufferViews[a.bufferView];
  const compressed = view.extensions?.EXT_meshopt_compression;
  let chunk;
  if (compressed) {
    chunk = Buffer.alloc(compressed.count * compressed.byteStride);
    const start = compressed.byteOffset ?? 0;
    MeshoptDecoder.decodeGltfBuffer(
      chunk,
      compressed.count,
      compressed.byteStride,
      bin.subarray(start, start + compressed.byteLength),
      compressed.mode,
      compressed.filter,
    );
  } else {
    const start = view.byteOffset ?? 0;
    chunk = bin.subarray(start, start + view.byteLength);
  }
  const reader = {
    5126: "readFloatLE",
    5125: "readUInt32LE",
    5123: "readUInt16LE",
    5121: "readUInt8",
  }[a.componentType];
  if (!reader || a.sparse) throw Error("Unsupported catalog accessor");
  const width = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[a.componentType];
  const stride = view.byteStride ?? components * width;
  return Array.from({ length: a.count }, (_, i) =>
    Array.from({ length: components }, (_, j) =>
      chunk[reader]((a.byteOffset ?? 0) + i * stride + j * width),
    ),
  );
}

const v = [],
  f = [];
for (const primitive of doc.meshes[meshNodes[0].mesh].primitives) {
  if ((primitive.mode ?? 4) !== 4) throw Error("Expected triangles");
  const offset = v.length;
  for (const [x, y, z] of accessor(primitive.attributes.POSITION, 3))
    v.push([1000 * x, -1000 * z, 1000 * y]);
  const indices = accessor(primitive.indices, 1).flat();
  for (let i = 0; i < indices.length; i += 3)
    f.push(indices.slice(i, i + 3).map((n) => n + offset));
}
await fs.writeFile(output, JSON.stringify({ v, f }));
