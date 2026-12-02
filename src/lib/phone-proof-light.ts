import * as THREE from "three";
import url from "../assets/lighting/5039-studio.bin?url";

// Each face uses one neutral light channel. Restore all six reflection levels so
// the rolled edge and the paper keep their original, different highlights.
export async function phoneProofLight(): Promise<THREE.Texture | undefined> {
  try {
    const response = await fetch(url);
    if (!response.ok || !response.body) return;
    const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    const size = new DataView(bytes.buffer).getUint16(0, true);
    const levels = bytes[2];
    if (size !== 256 || levels !== 6 || bytes[3] !== 1) return;
    let offset = 4;
    const colors = Uint16Array.from({ length: 256 }, (_, value) =>
      THREE.DataUtils.toHalfFloat(Math.expm1((value * Math.log(129)) / 255)),
    );
    const faces = Array.from({ length: 6 }, () => ({
      width: size,
      height: size,
      mipmaps: [] as THREE.CompressedTextureMipmap[],
    }));
    for (let level = 0; level < levels; level++) {
      const side = size >> level;
      for (let face = 0; face < 6; face++) {
        const rgba = new Uint16Array(side * side * 4);
        for (let y = 0; y < side; y++) {
          let value = 0;
          for (let x = 0; x < side; x++) {
            value = (value + bytes[offset++]!) & 255;
            const index = (y * side + x) * 4;
            rgba[index] = rgba[index + 1] = rgba[index + 2] = colors[value]!;
            rgba[index + 3] = 0x3c00;
          }
        }
        faces[face]!.mipmaps.push({ data: rgba, width: side, height: side });
      }
    }
    if (offset !== bytes.length) return;
    // Three expects a prefiltered file to include the sharpest mip (level zero)
    // in every face, just like its file-backed HDR environment loader.
    const cube: THREE.Texture = new THREE.CompressedCubeTexture(faces);
    cube.format = THREE.RGBAFormat;
    cube.generateMipmaps = false;
    cube.type = THREE.HalfFloatType;
    cube.colorSpace = THREE.LinearSRGBColorSpace;
    cube.minFilter = THREE.LinearMipmapLinearFilter;
    cube.magFilter = THREE.LinearFilter;
    cube.isPMREMTexture = true;
    cube.needsUpdate = true;
    return cube;
  } catch {
    return undefined;
  }
}
