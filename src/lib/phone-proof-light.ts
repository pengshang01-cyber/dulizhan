import * as THREE from "three";
import url from "../assets/lighting/5039-studio.bin?url";

// Each face uses one neutral light channel. Restore all six reflection levels so
// the rolled edge and the paper keep their original, different highlights.
export async function phoneProofLight(): Promise<
  THREE.CubeTexture | undefined
> {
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
    const mips: THREE.CubeTexture[] = [];
    for (let level = 0; level < levels; level++) {
      const side = size >> level;
      const faces: THREE.DataTexture[] = [];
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
        faces.push(
          new THREE.DataTexture(
            rgba,
            side,
            side,
            THREE.RGBAFormat,
            THREE.HalfFloatType,
          ),
        );
      }
      mips.push(new THREE.CubeTexture(faces));
    }
    if (offset !== bytes.length) return;
    const cube = mips.shift()!;
    cube.mipmaps = mips;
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
