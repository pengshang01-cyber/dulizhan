import { readFile, writeFile } from "node:fs/promises";
import process from "node:process";
import { MeshoptDecoder } from "meshoptimizer";

// Decode the exterior of the existing catalogue GLB. glTF's Y axis points up.
const [modelPath, outputPrefix] = process.argv.slice(2);
const glb = await readFile(modelPath);
const jsonLength = glb.readUInt32LE(12);
const document = JSON.parse(glb.subarray(20, 20 + jsonLength).toString("utf8"));
const binary = glb.subarray(28 + jsonLength);
const outer = document.meshes[0].primitives[0];
await MeshoptDecoder.ready;

for (const [suffix, index, componentType] of [
  ["v", outer.attributes.POSITION, 5126],
  ["n", outer.attributes.NORMAL, 5126],
  ["i", outer.indices, 5123],
]) {
  const accessor = document.accessors[index];
  const bufferView = document.bufferViews[accessor.bufferView];
  const compressed = bufferView.extensions?.EXT_meshopt_compression;
  if (
    !compressed ||
    accessor.componentType !== componentType ||
    accessor.byteOffset
  ) {
    throw new Error(
      "The photo comparison expects the original catalogue mesh layout.",
    );
  }
  const {
    byteOffset = 0,
    byteLength,
    byteStride,
    count,
    mode,
    filter,
  } = compressed;
  const decoded = new Uint8Array(count * byteStride);
  MeshoptDecoder.decodeGltfBuffer(
    decoded,
    count,
    byteStride,
    binary.subarray(byteOffset, byteOffset + byteLength),
    mode,
    filter,
  );
  await writeFile(outputPrefix + "-" + suffix + ".bin", decoded);
}
